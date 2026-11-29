import { randomUUID } from 'node:crypto'
import type {
  AdAsset,
  AdAssetKind,
  Campaign,
  CampaignItem,
  CampaignWithRelations,
  Schedule,
  ScheduleConfig,
  ScheduleKind,
  SystemEvent
} from '../../../shared/types'
import { getDb } from '../db'

interface AssetRow {
  id: string
  name: string
  kind: string
  source_file: string
  play_file: string
  mime: string
  duration_ms: number
  width: number | null
  height: number | null
  size_bytes: number
  thumb: string | null
  created_at: string
}

interface ScheduleRow {
  id: string
  name: string
  kind: string
  config_json: string
  enabled: number
  created_at: string
}

interface CampaignRow {
  id: string
  name: string
  asset_id: string
  schedule_id: string | null
  enabled: number
  priority: number
  weight: number
  starts_at: string | null
  ends_at: string | null
  days_mask: number
  time_from: string | null
  time_to: string | null
  max_per_day: number | null
  min_gap_min: number | null
  created_at: string
}

interface CampaignItemRow {
  campaign_id: string
  asset_id: string
  sort_order: number
  repeats: number
}

function mapAsset(row: AssetRow): AdAsset {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as AdAssetKind,
    sourceFile: row.source_file,
    playFile: row.play_file,
    mime: row.mime,
    durationMs: row.duration_ms,
    width: row.width,
    height: row.height,
    sizeBytes: row.size_bytes,
    thumb: row.thumb,
    createdAt: row.created_at
  }
}

function mapSchedule(row: ScheduleRow): Schedule {
  let config: ScheduleConfig = {}
  try {
    config = JSON.parse(row.config_json) as ScheduleConfig
  } catch {
    config = {}
  }

  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ScheduleKind,
    config,
    enabled: row.enabled === 1,
    createdAt: row.created_at
  }
}

function mapCampaign(row: CampaignRow): Campaign {
  return {
    id: row.id,
    name: row.name,
    assetId: row.asset_id,
    scheduleId: row.schedule_id,
    enabled: row.enabled === 1,
    priority: row.priority,
    weight: row.weight,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    daysMask: row.days_mask,
    timeFrom: row.time_from,
    timeTo: row.time_to,
    maxPerDay: row.max_per_day,
    minGapMin: row.min_gap_min,
    createdAt: row.created_at
  }
}

export function listAssets(): AdAsset[] {
  const rows = getDb().prepare('SELECT * FROM ad_assets ORDER BY created_at DESC').all() as AssetRow[]
  return rows.map(mapAsset)
}

export function getAsset(id: string): AdAsset | null {
  const row = getDb().prepare('SELECT * FROM ad_assets WHERE id = ?').get(id) as AssetRow | undefined
  return row ? mapAsset(row) : null
}

export function insertAsset(asset: AdAsset): AdAsset {
  getDb()
    .prepare(
      `INSERT INTO ad_assets
        (id, name, kind, source_file, play_file, mime, duration_ms, width, height, size_bytes, thumb, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      asset.id,
      asset.name,
      asset.kind,
      asset.sourceFile,
      asset.playFile,
      asset.mime,
      asset.durationMs,
      asset.width,
      asset.height,
      asset.sizeBytes,
      asset.thumb,
      asset.createdAt
    )
  return asset
}

export function renameAsset(id: string, name: string): AdAsset | null {
  const existing = getAsset(id)
  if (!existing) {
    return null
  }
  getDb().prepare('UPDATE ad_assets SET name = ? WHERE id = ?').run(name, id)
  return { ...existing, name }
}

export function deleteAssetRow(id: string): boolean {
  return getDb().prepare('DELETE FROM ad_assets WHERE id = ?').run(id).changes > 0
}

export function listSchedules(): Schedule[] {
  const rows = getDb().prepare('SELECT * FROM schedules ORDER BY created_at ASC').all() as ScheduleRow[]
  return rows.map(mapSchedule)
}

export function getSchedule(id: string): Schedule | null {
  const row = getDb().prepare('SELECT * FROM schedules WHERE id = ?').get(id) as ScheduleRow | undefined
  return row ? mapSchedule(row) : null
}

export function createSchedule(input: {
  name: string
  kind: ScheduleKind
  config: ScheduleConfig
  enabled?: boolean
}): Schedule {
  const schedule: Schedule = {
    id: randomUUID(),
    name: input.name,
    kind: input.kind,
    config: input.config,
    enabled: input.enabled ?? true,
    createdAt: new Date().toISOString()
  }

  getDb()
    .prepare('INSERT INTO schedules (id, name, kind, config_json, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(
      schedule.id,
      schedule.name,
      schedule.kind,
      JSON.stringify(schedule.config),
      schedule.enabled ? 1 : 0,
      schedule.createdAt
    )

  return schedule
}

export function updateSchedule(
  id: string,
  patch: Partial<Pick<Schedule, 'name' | 'kind' | 'config' | 'enabled'>>
): Schedule | null {
  const existing = getSchedule(id)
  if (!existing) {
    return null
  }

  const next: Schedule = { ...existing, ...patch }
  getDb()
    .prepare('UPDATE schedules SET name = ?, kind = ?, config_json = ?, enabled = ? WHERE id = ?')
    .run(next.name, next.kind, JSON.stringify(next.config), next.enabled ? 1 : 0, id)

  return next
}

export function deleteSchedule(id: string): boolean {
  return getDb().prepare('DELETE FROM schedules WHERE id = ?').run(id).changes > 0
}

export type CampaignCreateInput = Partial<Omit<Campaign, 'id' | 'createdAt'>> & {
  name: string
  assetId: string
  items?: Array<{ assetId: string; repeats: number }>
}

function listCampaignItems(campaignId: string, assets: Map<string, AdAsset>): CampaignItem[] {
  const rows = getDb()
    .prepare('SELECT campaign_id, asset_id, sort_order, repeats FROM campaign_items WHERE campaign_id = ? ORDER BY sort_order ASC')
    .all(campaignId) as CampaignItemRow[]
  return rows
    .map((row) => {
      const asset = assets.get(row.asset_id)
      return asset
        ? { assetId: row.asset_id, asset, sortOrder: row.sort_order, repeats: row.repeats }
        : null
    })
    .filter((item): item is CampaignItem => item !== null)
}

function saveCampaignItems(campaignId: string, items: Array<{ assetId: string; repeats: number }>): void {
  const db = getDb()
  db.prepare('DELETE FROM campaign_items WHERE campaign_id = ?').run(campaignId)
  const insert = db.prepare(
    'INSERT INTO campaign_items (id, campaign_id, asset_id, sort_order, repeats) VALUES (?, ?, ?, ?, ?)'
  )
  items.forEach((item, index) => insert.run(randomUUID(), campaignId, item.assetId, index, item.repeats))
}

export function listCampaigns(): Campaign[] {
  const rows = getDb().prepare('SELECT * FROM campaigns ORDER BY created_at ASC').all() as CampaignRow[]
  return rows.map(mapCampaign)
}

export function getCampaign(id: string): Campaign | null {
  const row = getDb().prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as CampaignRow | undefined
  return row ? mapCampaign(row) : null
}

export function createCampaign(input: CampaignCreateInput): Campaign {
  const campaign: Campaign = {
    id: randomUUID(),
    name: input.name,
    assetId: input.assetId,
    scheduleId: input.scheduleId ?? null,
    enabled: input.enabled ?? true,
    priority: input.priority ?? 0,
    weight: input.weight ?? 1,
    startsAt: input.startsAt ?? null,
    endsAt: input.endsAt ?? null,
    daysMask: input.daysMask ?? 127,
    timeFrom: input.timeFrom ?? null,
    timeTo: input.timeTo ?? null,
    maxPerDay: input.maxPerDay ?? null,
    minGapMin: input.minGapMin ?? null,
    createdAt: new Date().toISOString()
  }

  getDb()
    .prepare(
      `INSERT INTO campaigns
        (id, name, asset_id, schedule_id, enabled, priority, weight, starts_at, ends_at, days_mask, time_from, time_to, max_per_day, min_gap_min, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      campaign.id,
      campaign.name,
      campaign.assetId,
      campaign.scheduleId,
      campaign.enabled ? 1 : 0,
      campaign.priority,
      campaign.weight,
      campaign.startsAt,
      campaign.endsAt,
      campaign.daysMask,
      campaign.timeFrom,
      campaign.timeTo,
      campaign.maxPerDay,
      campaign.minGapMin,
    campaign.createdAt
  )

  saveCampaignItems(campaign.id, input.items ?? [{ assetId: campaign.assetId, repeats: 1 }])

  return campaign
}

export function updateCampaign(
  id: string,
  patch: Partial<Omit<Campaign, 'id' | 'createdAt'>> & { items?: Array<{ assetId: string; repeats: number }> }
): Campaign | null {
  const existing = getCampaign(id)
  if (!existing) {
    return null
  }

  const next: Campaign = { ...existing, ...patch }
  getDb()
    .prepare(
      `UPDATE campaigns SET
        name = ?, asset_id = ?, schedule_id = ?, enabled = ?, priority = ?, weight = ?,
        starts_at = ?, ends_at = ?, days_mask = ?, time_from = ?, time_to = ?,
        max_per_day = ?, min_gap_min = ?
       WHERE id = ?`
    )
    .run(
      next.name,
      next.assetId,
      next.scheduleId,
      next.enabled ? 1 : 0,
      next.priority,
      next.weight,
      next.startsAt,
      next.endsAt,
      next.daysMask,
      next.timeFrom,
      next.timeTo,
      next.maxPerDay,
      next.minGapMin,
    id
  )

  if (patch.items) {
    saveCampaignItems(id, patch.items)
  }

  return next
}

export function deleteCampaign(id: string): boolean {
  return getDb().prepare('DELETE FROM campaigns WHERE id = ?').run(id).changes > 0
}

export function listCampaignsWithRelations(): CampaignWithRelations[] {
  const assets = new Map(listAssets().map((asset) => [asset.id, asset]))
  const schedules = new Map(listSchedules().map((schedule) => [schedule.id, schedule]))

  return listCampaigns()
    .map((campaign) => {
      const asset = assets.get(campaign.assetId)
      if (!asset) {
        return null
      }
      return {
        ...campaign,
        asset,
        items: listCampaignItems(campaign.id, assets),
        schedule: campaign.scheduleId ? schedules.get(campaign.scheduleId) ?? null : null
      }
    })
    .filter((campaign): campaign is CampaignWithRelations => campaign !== null)
}

export function startAdPlay(input: {
  campaignId: string | null
  assetId: string
  channelId: string | null
  trigger: string
}): string {
  const id = randomUUID()
  getDb()
    .prepare(
      'INSERT INTO ad_plays (id, campaign_id, asset_id, channel_id, started_at, trigger) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      id,
      input.campaignId,
      input.assetId,
      input.channelId,
      new Date().toISOString(),
      input.trigger
    )
  return id
}

export function finishAdPlay(id: string, watchedMs: number, completed: boolean): void {
  getDb()
    .prepare('UPDATE ad_plays SET ended_at = ?, watched_ms = ?, completed = ? WHERE id = ?')
    .run(new Date().toISOString(), Math.max(0, Math.round(watchedMs)), completed ? 1 : 0, id)
}

export function lastPlayForCampaign(campaignId: string): number | null {
  const row = getDb()
    .prepare('SELECT MAX(started_at) AS value FROM ad_plays WHERE campaign_id = ?')
    .get(campaignId) as { value: string | null }

  if (!row.value) {
    return null
  }

  const parsed = Date.parse(row.value)
  return Number.isFinite(parsed) ? parsed : null
}

export function countPlaysForCampaignBetween(
  campaignId: string,
  fromIso: string,
  toIso: string
): number {
  const row = getDb()
    .prepare(
      'SELECT COUNT(*) AS count FROM ad_plays WHERE campaign_id = ? AND started_at >= ? AND started_at < ?'
    )
    .get(campaignId, fromIso, toIso) as { count: number }
  return row.count
}

export function logSystemEvent(
  level: 'info' | 'warn' | 'error',
  code: string,
  message: string,
  meta?: unknown
): void {
  getDb()
    .prepare(
      'INSERT INTO system_events (id, level, code, message, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      randomUUID(),
      level,
      code,
      message,
      meta === undefined ? null : JSON.stringify(meta),
      new Date().toISOString()
    )
}

interface SystemEventRow {
  id: string
  level: string
  code: string
  message: string
  meta_json: string | null
  created_at: string
}

export function listSystemEvents(limit: number): SystemEvent[] {
  const rows = getDb()
    .prepare('SELECT * FROM system_events ORDER BY created_at DESC LIMIT ?')
    .all(limit) as SystemEventRow[]

  return rows.map((row) => {
    let meta: unknown = null
    if (row.meta_json) {
      try {
        meta = JSON.parse(row.meta_json) as unknown
      } catch {
        meta = row.meta_json
      }
    }

    return {
      id: row.id,
      level: row.level as SystemEvent['level'],
      code: row.code,
      message: row.message,
      meta,
      createdAt: row.created_at
    }
  })
}
