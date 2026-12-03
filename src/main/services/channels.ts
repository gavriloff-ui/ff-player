import { randomUUID } from 'node:crypto'
import type { Channel, ChannelCheckResult, ChannelImportResult } from '../../shared/types'
import { restoreTarget, shouldRememberChannel } from '../../shared/restore'
import { getDb } from './db'
import { getPlayerState, updatePlayerState } from './playerBridge'
import { getSettings, updateSettings } from './settings'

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

interface ImportedChannel {
  name: string
  url: string
  logo: string | null
}

function parseExtInf(line: string): Pick<ImportedChannel, 'name' | 'logo'> {
  const comma = line.lastIndexOf(',')
  const name = (comma >= 0 ? line.slice(comma + 1) : '').trim()
  const logo = /tvg-logo=(?:"([^"]*)"|'([^']*)'|([^\s,]+))/i.exec(line)
  return { name, logo: logo?.[1] ?? logo?.[2] ?? logo?.[3] ?? null }
}

export function parseM3uChannels(content: string): { channels: ImportedChannel[]; invalid: number } {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  const channels: ImportedChannel[] = []
  let pending: Pick<ImportedChannel, 'name' | 'logo'> | null = null
  let invalid = 0

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    if (line.startsWith('#EXTINF:')) {
      pending = parseExtInf(line)
      continue
    }
    if (line.startsWith('#')) continue

    if (!pending) {
      invalid += 1
      continue
    }

    try {
      const url = new URL(line)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported protocol')
      channels.push({ name: pending.name || url.hostname, url: url.toString(), logo: pending.logo })
    } catch {
      invalid += 1
    }
    pending = null
  }

  if (pending) invalid += 1
  return { channels, invalid }
}

export function importM3uChannels(content: string): ChannelImportResult {
  const parsed = parseM3uChannels(content)
  const db = getDb()
  const existingUrls = new Set(
    (db.prepare('SELECT url FROM channels').all() as Array<{ url: string }>).map((row) => row.url)
  )
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM channels').get() as {
    value: number
  }
  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO channels (id, name, url, logo, sort_order, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
  let imported = 0
  let skipped = 0

  const save = db.transaction(() => {
    for (const channel of parsed.channels) {
      if (existingUrls.has(channel.url)) {
        skipped += 1
        continue
      }
      insert.run(randomUUID(), channel.name, channel.url, channel.logo, maxOrder.value + imported + 1, 1, now)
      existingUrls.add(channel.url)
      imported += 1
    }
  })
  save()

  return { imported, skipped, invalid: parsed.invalid }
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

/** Remembers a channel as the one to resume after a restart. */
export function rememberChannel(channelId: string | null): void {
  const remembered = getSettings().lastChannelId
  if (!shouldRememberChannel({ channelId }, remembered)) {
    return
  }
  if (getChannel(channelId as string)) {
    updateSettings({ lastChannelId: channelId })
  }
}

/**
 * The channel that should resume on start-up: the remembered one, if it still
 * exists and is enabled and the operator asked to restore it.
 */
export function getRestoreChannel(): Channel | null {
  const { restoreChannel, lastChannelId } = getSettings()
  const channel = lastChannelId ? getChannel(lastChannelId) : null
  return restoreTarget({ restore: restoreChannel, lastChannelId }, channel)
}

export function deleteChannel(id: string): boolean {
  const result = getDb().prepare('DELETE FROM channels WHERE id = ?').run(id)
  return result.changes > 0
}

/** Drops the stored stream check for a channel that no longer exists. */
export function forgetChannelChecks(id: string): void {
  const { channelChecks } = getPlayerState()
  if (!(id in channelChecks)) {
    return
  }
  const next = { ...channelChecks }
  delete next[id]
  updatePlayerState({ channelChecks: next })
}

const CHECK_TIMEOUT_MS = 8000

/**
 * Probes the channel stream from the server side. HEAD is enough for most HLS
 * origins; some reject it, so a ranged GET is used as a fallback.
 */
export async function checkChannel(id: string): Promise<ChannelCheckResult | null> {
  const channel = getChannel(id)
  if (!channel) {
    return null
  }

  const started = Date.now()
  const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS)

  try {
    let response = await fetch(channel.url, {
      method: 'HEAD',
      redirect: 'follow',
      signal,
      headers: { 'user-agent': 'ff-player-status-check' }
    })

    if (response.status >= 400) {
      await response.body?.cancel().catch(() => undefined)
      response = await fetch(channel.url, {
        method: 'GET',
        redirect: 'follow',
        signal,
        headers: {
          'user-agent': 'ff-player-status-check',
          range: 'bytes=0-2047'
        }
      })
    }

    await response.body?.cancel().catch(() => undefined)
    return {
      online: response.ok,
      status: response.status,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      error: null
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    return {
      online: false,
      status: null,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      error: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network'
    }
  }
}
