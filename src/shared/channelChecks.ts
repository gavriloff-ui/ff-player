import type { ChannelCheckResult } from './types'

export interface StoredChannelCheck {
  result: ChannelCheckResult | null
  /** Set when a check started but has not produced a result yet. */
  pendingSince: string | null
}

export type ChannelCheckMap = Record<string, StoredChannelCheck>

/**
 * Merges a persisted check snapshot into the current map. Checks that are
 * still running in this panel win over the stored snapshot, which may be older.
 */
export function mergeChannelChecks(
  current: ChannelCheckMap,
  stored: ChannelCheckMap
): ChannelCheckMap {
  const next: ChannelCheckMap = { ...current }
  for (const [id, entry] of Object.entries(stored)) {
    const running = next[id]?.pendingSince
    if (running) continue
    next[id] = entry
  }
  return next
}
