import { describe, expect, it } from 'vitest'
import type { Channel } from './types'
import { restoreTarget, shouldRememberChannel } from './restore'

function channel(patch: Partial<Channel>): Channel {
  return {
    id: 'c1',
    name: 'Канал',
    url: 'https://example.test/live.m3u8',
    logo: null,
    sortOrder: 0,
    enabled: true,
    createdAt: '2026-12-03T00:00:00.000Z',
    ...patch
  }
}

describe('restoreTarget', () => {
  it('returns the remembered channel when it is still usable', () => {
    const last = channel({})
    expect(restoreTarget({ restore: true, lastChannelId: 'c1' }, last)).toEqual(last)
  })

  it('skips when restore is disabled or nothing was remembered', () => {
    expect(restoreTarget({ restore: false, lastChannelId: 'c1' }, channel({}))).toBeNull()
    expect(restoreTarget({ restore: true, lastChannelId: null }, null)).toBeNull()
  })

  it('skips deleted and disabled channels', () => {
    expect(restoreTarget({ restore: true, lastChannelId: 'c1' }, null)).toBeNull()
    expect(restoreTarget({ restore: true, lastChannelId: 'c1' }, channel({ enabled: false }))).toBeNull()
  })
})

describe('shouldRememberChannel', () => {
  it('stores the reported on-air channel after restarts and start-up', () => {
    expect(shouldRememberChannel({ channelId: 'c1' }, null)).toBe(true)
    expect(shouldRememberChannel({ channelId: 'c1' }, 'c2')).toBe(true)
  })

  it('keeps the remembered channel when the player stops or is idle', () => {
    expect(shouldRememberChannel({ channelId: null }, 'c1')).toBe(false)
    expect(shouldRememberChannel({ channelId: 'c1' }, 'c1')).toBe(false)
  })
})
