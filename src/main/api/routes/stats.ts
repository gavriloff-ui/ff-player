import type { FastifyPluginAsync } from 'fastify'
import { statsRangeSchema } from '../../../shared/schemas'
import type { AdStatsRow, StatsDailyPoint, StatsSummary } from '../../../shared/types'
import { getDb } from '../../services/db'
import { requireAuth } from '../guards'

const DAY_MS = 24 * 60 * 60 * 1000

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function resolveRange(query: unknown): { from: string; to: string } {
  const parsed = statsRangeSchema.safeParse(query)
  const now = new Date()
  const to = parsed.success && parsed.data.to ? new Date(parsed.data.to) : now
  const from =
    parsed.success && parsed.data.from ? new Date(parsed.data.from) : new Date(to.getTime() - 7 * DAY_MS)

  return { from: from.toISOString(), to: to.toISOString() }
}

export const statsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/stats/summary', async (request): Promise<StatsSummary> => {
    const range = resolveRange(request.query)
    const db = getDb()

    const ads = db
      .prepare(
        'SELECT COUNT(*) AS plays, COALESCE(SUM(completed), 0) AS completed FROM ad_plays WHERE started_at >= ? AND started_at <= ?'
      )
      .get(range.from, range.to) as { plays: number; completed: number }

    const sessions = db
      .prepare(
        'SELECT COALESCE(SUM(seconds), 0) AS seconds FROM channel_sessions WHERE started_at >= ? AND started_at <= ?'
      )
      .get(range.from, range.to) as { seconds: number }

    const errors = db
      .prepare(
        "SELECT COUNT(*) AS count FROM system_events WHERE level = 'error' AND created_at >= ? AND created_at <= ?"
      )
      .get(range.from, range.to) as { count: number }

    return {
      from: range.from,
      to: range.to,
      adPlays: ads.plays,
      adCompleted: ads.completed,
      watchSeconds: sessions.seconds,
      errors: errors.count
    }
  })

  fastify.get('/api/stats/daily', async (request): Promise<StatsDailyPoint[]> => {
    const range = resolveRange(request.query)
    const rows = getDb()
      .prepare(
        'SELECT started_at, completed FROM ad_plays WHERE started_at >= ? AND started_at <= ?'
      )
      .all(range.from, range.to) as Array<{ started_at: string; completed: number }>

    const buckets = new Map<string, StatsDailyPoint>()
    const cursor = new Date(range.from)
    cursor.setHours(0, 0, 0, 0)
    const last = new Date(range.to)

    while (cursor <= last) {
      const key = localDateKey(cursor)
      buckets.set(key, { date: key, plays: 0, completed: 0 })
      cursor.setDate(cursor.getDate() + 1)
    }

    for (const row of rows) {
      const key = localDateKey(new Date(row.started_at))
      const bucket = buckets.get(key)
      if (bucket) {
        bucket.plays += 1
        bucket.completed += row.completed
      }
    }

    return [...buckets.values()]
  })

  fastify.get('/api/stats/ads', async (request): Promise<AdStatsRow[]> => {
    const range = resolveRange(request.query)
    const rows = getDb()
      .prepare(
        `SELECT p.asset_id AS assetId,
                COALESCE(a.name, p.asset_id) AS name,
                COUNT(*) AS plays,
                COALESCE(SUM(p.completed), 0) AS completed,
                COALESCE(SUM(p.watched_ms), 0) AS watchedMs
         FROM ad_plays p
         LEFT JOIN ad_assets a ON a.id = p.asset_id
         WHERE p.started_at >= ? AND p.started_at <= ?
         GROUP BY p.asset_id
         ORDER BY plays DESC, name ASC`
      )
      .all(range.from, range.to) as Array<{
      assetId: string
      name: string
      plays: number
      completed: number
      watchedMs: number
    }>

    return rows.map((row) => ({
      assetId: row.assetId,
      name: row.name,
      plays: row.plays,
      completed: row.completed,
      watchSeconds: Math.round(row.watchedMs / 1000)
    }))
  })

  fastify.get('/api/stats/export.csv', async (request, reply) => {
    const range = resolveRange(request.query)
    const rows = getDb()
      .prepare(
        'SELECT started_at, ended_at, asset_id, channel_id, watched_ms, completed, trigger FROM ad_plays WHERE started_at >= ? AND started_at <= ? ORDER BY started_at ASC'
      )
      .all(range.from, range.to) as Array<{
      started_at: string
      ended_at: string | null
      asset_id: string
      channel_id: string | null
      watched_ms: number
      completed: number
      trigger: string
    }>

    const header = 'started_at,ended_at,asset_id,channel_id,watched_ms,completed,trigger'
    const lines = rows.map((row) =>
      [
        row.started_at,
        row.ended_at ?? '',
        row.asset_id,
        row.channel_id ?? '',
        row.watched_ms,
        row.completed,
        row.trigger
      ]
        .map((value) => `"${String(value).replaceAll('"', '""')}"`)
        .join(',')
    )

    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="ad-plays.csv"')
    return `\uFEFF${[header, ...lines].join('\n')}\n`
  })
}
