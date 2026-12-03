import type { Channel } from './types'

export interface RestorePreferences {
  restore: boolean
  lastChannelId: string | null
}

/** The channel to resume on start-up, or `null` when nothing should resume. */
export function restoreTarget(
  preferences: RestorePreferences,
  channel: Channel | null
): Channel | null {
  if (!preferences.restore || !preferences.lastChannelId || !channel) {
    return null
  }
  return channel.enabled ? channel : null
}

/**
 * Whether the on-air channel reported by the player should replace the
 * remembered one. A stopped player reports no channel and must not forget it.
 */
export function shouldRememberChannel(
  reported: { channelId: string | null },
  remembered: string | null
): boolean {
  return reported.channelId !== null && reported.channelId !== remembered
}
