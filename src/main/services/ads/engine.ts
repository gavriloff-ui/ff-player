import type {
  AdAsset,
  AdPlayerEvent,
  AdPlayback,
  CampaignWithRelations
} from '../../../shared/types'
import { nextAdDueAt } from '../../../shared/adTiming'
import { continuousQueue, pickContinuousCampaign } from '../../../shared/continuous'
import { parseTimeToMinutes } from '../../../shared/schedule'
import { getPlayerState, sendPlayerCommand, updatePlayerState } from '../playerBridge'
import { getSettings } from '../settings'
import {
  countPlaysForCampaignBetween,
  finishAdPlay,
  lastPlayForCampaign,
  listCampaignsWithRelations,
  logSystemEvent,
  startAdPlay
} from './repository'
import { adUrl } from './storage'

const DAY_MS = 86_400_000
const TICK_MS = 1000
const PRELOAD_MS = 5000

interface CurrentAd {
  playId: string
  asset: AdAsset
  campaignId: string | null
  startedAt: number
  queue: Array<{ asset: AdAsset; campaignId: string | null }>
}

interface Candidate {
  campaign: CampaignWithRelations
  dueAt: number
}

function isTimeInWindow(now: Date, from: string, to: string): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes()
  const start = parseTimeToMinutes(from)
  const end = parseTimeToMinutes(to)

  if (start === end) {
    return true
  }
  if (start < end) {
    return minutes >= start && minutes < end
  }
  return minutes >= start || minutes < end
}

function pickCampaign(campaigns: CampaignWithRelations[]): CampaignWithRelations {
  const topPriority = Math.max(...campaigns.map((campaign) => campaign.priority))
  const pool = campaigns.filter((campaign) => campaign.priority === topPriority)
  const total = pool.reduce((sum, campaign) => sum + Math.max(1, campaign.weight), 0)

  let roll = Math.random() * total
  for (const campaign of pool) {
    roll -= Math.max(1, campaign.weight)
    if (roll <= 0) {
      return campaign
    }
  }

  return pool[0] as CampaignWithRelations
}

function toPlayback(asset: AdAsset, campaignId: string | null): AdPlayback {
  return {
    campaignId,
    assetId: asset.id,
    name: asset.name,
    url: adUrl(asset.playFile),
    durationMs: asset.durationMs
  }
}

class AdEngine {
  private timer: NodeJS.Timeout | null = null
  private guard: NodeJS.Timeout | null = null
  private current: CurrentAd | null = null
  private prepared: { key: string; dueAt: number } | null = null

  start(): void {
    if (this.timer) {
      return
    }
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.clearGuard()
    if (this.current) {
      finishAdPlay(this.current.playId, Date.now() - this.current.startedAt, false)
    }
    this.current = null
    this.prepared = null
  }

  invalidate(): void {
    this.prepared = null
  }

  isPlaying(): boolean {
    return this.current !== null
  }

  playAsset(asset: AdAsset, trigger: 'manual' | 'schedule', campaignId: string | null): boolean {
    if (this.current) {
      return false
    }

    const state = getPlayerState()
    if (!state.channelUrl) {
      return false
    }

    this.begin(asset, campaignId, trigger, state.channelId, [])
    return true
  }

  handlePlayerEvent(event: AdPlayerEvent): void {
    const current = this.current
    if (!current || current.asset.id !== event.assetId) {
      return
    }

    const watchedMs = Math.max(0, Math.min(event.watchedMs, current.asset.durationMs))
    const completed = event.type === 'ended' && watchedMs >= current.asset.durationMs * 0.95

    finishAdPlay(current.playId, watchedMs, completed)

    if (event.type === 'error') {
      logSystemEvent('warn', 'ad_playback_error', event.message ?? 'ad playback failed', {
        assetId: event.assetId
      })
    }

    this.clearGuard()
    const next = current.queue.shift()
    if (next) {
      this.current = null
      this.begin(next.asset, next.campaignId, 'schedule', getPlayerState().channelId, current.queue)
    } else {
      this.current = null
      updatePlayerState({ adPlaying: false })
    }
  }

  private tick(): void {
    if (this.current) {
      return
    }

    const settings = getSettings()
    if (!settings.adsEnabled) {
      return
    }

    const state = getPlayerState()
    if (!state.playing || !state.channelUrl || state.screenBlank) {
      return
    }

    // Continuous mode ("постоянно показывать рекламу"): rotate the chosen
    // campaign's block back to back, ignoring its schedule and limits.
    if (settings.continuousAds && this.playContinuous(settings.continuousAdsCampaignId)) {
      return
    }

    const now = new Date()
    const candidates = this.collectCandidates(now, state.startedAt)
    const due = candidates.filter((candidate) => candidate.dueAt <= now.getTime())

    if (due.length > 0) {
      const chosen = pickCampaign(due.map((candidate) => candidate.campaign))
      const queue = chosen.items.flatMap((item) =>
        Array.from({ length: item.repeats }, () => ({ asset: item.asset, campaignId: chosen.id }))
      )
      const first = queue.shift()
      if (first) this.begin(first.asset, first.campaignId, 'schedule', state.channelId, queue)
      return
    }

    this.preloadNext(candidates, now)
  }

  private playContinuous(campaignId: string | null): boolean {
    const chosen = pickContinuousCampaign(listCampaignsWithRelations(), campaignId)
    if (!chosen) {
      return false
    }

    const byId = new Map<string, AdAsset>()
    for (const item of chosen.items) byId.set(item.asset.id, item.asset)
    byId.set(chosen.asset.id, chosen.asset)

    const queue = continuousQueue([chosen]).flatMap((play) => {
      const asset = byId.get(play.assetId)
      return asset ? [{ asset, campaignId: play.campaignId }] : []
    })
    const first = queue.shift()
    if (!first) {
      return false
    }

    this.begin(first.asset, first.campaignId, 'schedule', getPlayerState().channelId, queue)
    return true
  }

  private collectCandidates(now: Date, startedAt: string | null): Candidate[] {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const dayEnd = new Date(dayStart.getTime() + DAY_MS)
    const dayStartIso = dayStart.toISOString()
    const dayEndIso = dayEnd.toISOString()
    const result: Candidate[] = []

    for (const campaign of listCampaignsWithRelations()) {
      if (!campaign.enabled) {
        continue
      }
      if (campaign.startsAt && now.getTime() < Date.parse(campaign.startsAt)) {
        continue
      }
      if (campaign.endsAt && now.getTime() > Date.parse(campaign.endsAt)) {
        continue
      }
      if ((campaign.daysMask & (1 << now.getDay())) === 0) {
        continue
      }
      if (
        campaign.timeFrom &&
        campaign.timeTo &&
        !isTimeInWindow(now, campaign.timeFrom, campaign.timeTo)
      ) {
        continue
      }

      const last = lastPlayForCampaign(campaign.id)

      if (
        campaign.minGapMin !== null &&
        last !== null &&
        now.getTime() - last < campaign.minGapMin * 60_000
      ) {
        continue
      }

      if (
        campaign.maxPerDay !== null &&
        countPlaysForCampaignBetween(campaign.id, dayStartIso, dayEndIso) >= campaign.maxPerDay
      ) {
        continue
      }

      const dueAt = campaign.schedule
        ? nextAdDueAt(campaign.schedule, now, last, startedAt)
        : null
      if (dueAt === null) {
        continue
      }

      result.push({ campaign, dueAt })
    }

    return result
  }

  private preloadNext(candidates: Candidate[], now: Date): void {
    const upcoming = candidates.filter(
      (candidate) =>
        candidate.dueAt > now.getTime() && candidate.dueAt - now.getTime() <= PRELOAD_MS
    )

    if (upcoming.length === 0) {
      return
    }

    upcoming.sort(
      (left, right) =>
        right.campaign.priority - left.campaign.priority || left.dueAt - right.dueAt
    )

    const next = upcoming[0]
    if (!next) {
      return
    }

    const key = `${next.campaign.id}:${next.dueAt}`
    if (this.prepared?.key === key) {
      return
    }

    this.prepared = { key, dueAt: next.dueAt }
    sendPlayerCommand({
      type: 'ad-prepare',
      ad: toPlayback(next.campaign.items[0]?.asset ?? next.campaign.asset, next.campaign.id)
    })
  }

  private begin(
    asset: AdAsset,
    campaignId: string | null,
    trigger: 'manual' | 'schedule',
    channelId: string | null,
    queue: Array<{ asset: AdAsset; campaignId: string | null }>
  ): void {
    const playId = startAdPlay({
      campaignId,
      assetId: asset.id,
      channelId,
      trigger
    })

    this.current = { playId, asset, campaignId, startedAt: Date.now(), queue }
    this.prepared = null
    updatePlayerState({ adPlaying: true })

    sendPlayerCommand({
      type: 'ad-play',
      ad: toPlayback(asset, campaignId)
    })

    this.guard = setTimeout(() => this.handleTimeout(), asset.durationMs + 30_000)
  }

  private handleTimeout(): void {
    const current = this.current
    if (!current) {
      return
    }

    finishAdPlay(current.playId, 0, false)
    logSystemEvent('error', 'ad_timeout', 'ad playback did not finish in time', {
      assetId: current.asset.id
    })

    this.current = null
    this.guard = null
    updatePlayerState({ adPlaying: false })
    sendPlayerCommand({ type: 'ad-stop' })
  }

  private clearGuard(): void {
    if (this.guard) {
      clearTimeout(this.guard)
      this.guard = null
    }
  }
}

export const adEngine = new AdEngine()
