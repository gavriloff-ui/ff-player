import { randomUUID } from 'node:crypto'
import type { PlayerState } from '../../shared/types'
import { getDb } from './db'

interface ActiveSession {
  id: string
  channelId: string
  startedAt: number
}

let current: ActiveSession | null = null

function finalize(): void {
  if (!current) {
    return
  }

  const seconds = Math.max(0, Math.round((Date.now() - current.startedAt) / 1000))
  getDb()
    .prepare('UPDATE channel_sessions SET ended_at = ?, seconds = ? WHERE id = ?')
    .run(new Date().toISOString(), seconds, current.id)
  current = null
}

/** Tracks watch time for the currently aired channel. */
export function trackPlayerState(next: PlayerState): void {
  const active = next.playing && next.channelId !== null && next.channelUrl !== null

  if (current && (!active || current.channelId !== next.channelId)) {
    finalize()
  }

  if (!current && active && next.channelId) {
    const id = randomUUID()
    const now = Date.now()
    getDb()
      .prepare(
        'INSERT INTO channel_sessions (id, channel_id, started_at, seconds, errors) VALUES (?, ?, ?, 0, 0)'
      )
      .run(id, next.channelId, new Date(now).toISOString())
    current = { id, channelId: next.channelId, startedAt: now }
  }
}

export function finalizeSession(): void {
  finalize()
}
