import { randomUUID } from 'node:crypto'
import type { Channel } from '../../shared/types'
import { getDb } from './db'

interface ChannelRow {
  id: string
  name: string
  url: string
  logo: string | null
  sort_order: number
  enabled: number
  created_at: string
}

function mapChannel(row: ChannelRow): Channel {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    logo: row.logo,
    sortOrder: row.sort_order,
    enabled: row.enabled === 1,
    createdAt: row.created_at
  }
}

export function listChannels(): Channel[] {
  const rows = getDb()
    .prepare('SELECT * FROM channels ORDER BY sort_order ASC, created_at ASC')
    .all() as ChannelRow[]
  return rows.map(mapChannel)
}

export function getChannel(id: string): Channel | null {
  const row = getDb().prepare('SELECT * FROM channels WHERE id = ?').get(id) as ChannelRow | undefined
  return row ? mapChannel(row) : null
}

export function createChannel(input: {
  name: string
  url: string
  logo?: string | null
  enabled?: boolean
}): Channel {
  const db = getDb()
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM channels').get() as {
    value: number
  }

  const channel: Channel = {
    id: randomUUID(),
    name: input.name,
    url: input.url,
    logo: input.logo ?? null,
    sortOrder: maxOrder.value + 1,
    enabled: input.enabled ?? true,
    createdAt: new Date().toISOString()
  }

  db.prepare(
    'INSERT INTO channels (id, name, url, logo, sort_order, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    channel.id,
    channel.name,
    channel.url,
    channel.logo,
    channel.sortOrder,
    channel.enabled ? 1 : 0,
    channel.createdAt
  )

  return channel
}

export function updateChannel(
  id: string,
  patch: Partial<Pick<Channel, 'name' | 'url' | 'logo' | 'enabled' | 'sortOrder'>>
): Channel | null {
  const existing = getChannel(id)
  if (!existing) {
    return null
  }

  const next: Channel = { ...existing, ...patch }

  getDb()
    .prepare('UPDATE channels SET name = ?, url = ?, logo = ?, sort_order = ?, enabled = ? WHERE id = ?')
    .run(next.name, next.url, next.logo, next.sortOrder, next.enabled ? 1 : 0, id)

  return next
}

export function deleteChannel(id: string): boolean {
  const result = getDb().prepare('DELETE FROM channels WHERE id = ?').run(id)
  return result.changes > 0
}
