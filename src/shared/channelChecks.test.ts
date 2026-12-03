import { describe, expect, it } from 'vitest'
import { mergeChannelChecks } from './channelChecks'

const done = (status: number) => ({
  result: {
    online: status === 200,
    status,
    latencyMs: 40,
    checkedAt: '2026-12-03T10:00:00.000Z',
    error: null
  },
  pendingSince: null
})

describe('mergeChannelChecks', () => {
  it('keeps checks that are still running in the panel', () => {
    const merged = mergeChannelChecks(
      { a: { result: done(200).result, pendingSince: '2026-12-03T10:00:05.000Z' } },
      { a: done(500), b: done(200) }
    )
    expect(merged.a?.pendingSince).toBe('2026-12-03T10:00:05.000Z')
    expect(merged.b?.result.status).toBe(200)
  })

  it('restores stored results for channels the panel does not track yet', () => {
    const merged = mergeChannelChecks({}, { a: done(404) })
    expect(merged.a?.result.online).toBe(false)
    expect(merged.a?.result.status).toBe(404)
  })
})
