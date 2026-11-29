import type {
  AdAsset,
  AdPlayerEvent,
  CampaignWithRelations,
  CronScheduleConfig,
  IntervalScheduleConfig
} from '../../../shared/types'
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
const TRIGGER_WINDOW_MS = 5000

interface CurrentAd {
  playId: string
  asset: AdAsset
  campaignId: string | null
  startedAt: number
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

class AdEngine {
  private timer: NodeJS.Timeout | null = null
  private guard: NodeJS.Timeout | null = null
  private current: CurrentAd | null = null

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
  }

  invalidate(): void {
    // Reservations are recomputed on every tick; kept for API symmetry.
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

    this.begin(asset, campaignId, trigger, state.channelId)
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
    this.current = null
    updatePlayerState({ adPlaying: false })
  }

  private tick(): void {
    if (this.current) {
      return
    }

    if (!getSettings().adsEnabled) {
      return
    }

    const state = getPlayerState()
    if (!state.playing || !state.channelUrl || state.screenBlank) {
      return
    }

    const now = new Date()
    const due = this.collectDue(now, state.startedAt)
    if (due.length === 0) {
      return
    }

    const chosen = pickCampaign(due)
    this.begin(chosen.asset, chosen.id, 'schedule', state.channelId)
  }

  private collectDue(now: Date, startedAt: string | null): CampaignWithRelations[] {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const dayEnd = new Date(dayStart.getTime() + DAY_MS)
    const dayStartIso = dayStart.toISOString()
    const dayEndIso = dayEnd.toISOString()
    const result: CampaignWithRelations[] = []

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

      if (!this.isDue(campaign, now, last, startedAt)) {
        continue
      }

      result.push(campaign)
    }

    return result
  }

  private isDue(
    campaign: CampaignWithRelations,
    now: Date,
    last: number | null,
    startedAt: string | null
  ): boolean {
    const schedule = campaign.schedule
    if (!schedule || !schedule.enabled) {
      return false
    }

    if (schedule.kind === 'ad_cron') {
      const config = schedule.config as CronScheduleConfig
      if (!Array.isArray(config.times) || !Array.isArray(config.days)) {
        return false
      }
      if (!config.days.includes(now.getDay())) {
        return false
      }

      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      if (!config.times.includes(hhmm)) {
        return false
      }

      const minuteStart = new Date(now)
      minuteStart.setSeconds(0, 0)
      return last === null || last < minuteStart.getTime()
    }

    if (schedule.kind === 'ad_interval') {
      const config = schedule.config as IntervalScheduleConfig
      if (!config.everyMinutes) {
        return false
      }

      const period = config.everyMinutes * 60_000

      if (config.anchor === 'playback') {
        const anchor = startedAt ? Date.parse(startedAt) : Number.NaN
        if (!Number.isFinite(anchor)) {
          return false
        }
        const base = Math.max(last ?? 0, anchor)
        return now.getTime() >= base + period
      }

      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

      if (last === null) {
        const elapsed = now.getTime() - dayStart
        return elapsed % period <= TRIGGER_WINDOW_MS
      }

      const boundary = dayStart + (Math.floor((last - dayStart) / period) + 1) * period
      return now.getTime() >= boundary
    }

    return false
  }

  private begin(
    asset: AdAsset,
    campaignId: string | null,
    trigger: 'manual' | 'schedule',
    channelId: string | null
  ): void {
    const playId = startAdPlay({
      campaignId,
      assetId: asset.id,
      channelId,
      trigger
    })

    this.current = { playId, asset, campaignId, startedAt: Date.now() }
    updatePlayerState({ adPlaying: true })

    sendPlayerCommand({
      type: 'ad-play',
      ad: {
        campaignId,
        assetId: asset.id,
        name: asset.name,
        url: adUrl(asset.playFile),
        durationMs: asset.durationMs
      }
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
