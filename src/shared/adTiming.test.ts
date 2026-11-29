import { describe, expect, it } from 'vitest'
import { nextAdDueAt } from './adTiming'
import type { ScheduleConfig, ScheduleKind } from './types'

function schedule(kind: ScheduleKind, config: ScheduleConfig, enabled = true) {
  return { kind, config, enabled }
}

function at(year: number, month: number, day: number, hours: number, minutes: number, seconds = 0): number {
  return new Date(year, month - 1, day, hours, minutes, seconds).getTime()
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

function cron(times: string[], days = ALL_DAYS) {
  return schedule('ad_cron', { times, days })
}

function interval(everyMinutes: number, anchor: 'playback' | 'clock') {
  return schedule('ad_interval', { everyMinutes, anchor })
}

describe('nextAdDueAt: cron', () => {
  const times = cron(['09:00', '12:00'])

  it('returns the next time later today', () => {
    expect(nextAdDueAt(times, new Date(at(2026, 11, 29, 8, 59, 56)), null, null)).toBe(
      at(2026, 11, 29, 9, 0)
    )
  })

  it('keeps the show due during the first minute', () => {
    expect(nextAdDueAt(times, new Date(at(2026, 11, 29, 9, 0, 30)), null, null)).toBe(
      at(2026, 11, 29, 9, 0)
    )
  })

  it('skips an occurrence that was already played', () => {
    const last = at(2026, 11, 29, 9, 0, 30)
    expect(nextAdDueAt(times, new Date(at(2026, 11, 29, 9, 0, 40)), last, null)).toBe(
      at(2026, 11, 29, 12, 0)
    )
  })

  it('moves to the next day after the last time', () => {
    expect(nextAdDueAt(times, new Date(at(2026, 11, 29, 13, 0)), null, null)).toBe(
      at(2026, 11, 30, 9, 0)
    )
  })

  it('respects the weekday mask', () => {
    const mondays = cron(['09:00'], [1])
    expect(nextAdDueAt(mondays, new Date(at(2026, 11, 29, 12, 0)), null, null)).toBe(
      at(2026, 11, 30, 9, 0)
    )
  })

  it('never fires when disabled', () => {
    expect(nextAdDueAt(cron(['09:00'], ALL_DAYS), new Date(at(2026, 11, 29, 8, 0)), null, null)).toBe(
      at(2026, 11, 29, 9, 0)
    )
    const disabled = { ...cron(['09:00']), enabled: false }
    expect(nextAdDueAt(disabled, new Date(at(2026, 11, 29, 8, 0)), null, null)).toBeNull()
  })
})

describe('nextAdDueAt: interval from playback start', () => {
  const startedAt = new Date(at(2026, 11, 29, 10, 0)).toISOString()

  it('counts from the playback start', () => {
    expect(
      nextAdDueAt(interval(30, 'playback'), new Date(at(2026, 11, 29, 10, 10)), null, startedAt)
    ).toBe(at(2026, 11, 29, 10, 30))
  })

  it('counts from the last show', () => {
    expect(
      nextAdDueAt(
        interval(30, 'playback'),
        new Date(at(2026, 11, 29, 10, 45)),
        at(2026, 11, 29, 10, 40),
        startedAt
      )
    ).toBe(at(2026, 11, 29, 11, 10))
  })

  it('requires a playback anchor', () => {
    expect(
      nextAdDueAt(interval(30, 'playback'), new Date(at(2026, 11, 29, 10, 45)), null, null)
    ).toBeNull()
  })
})

describe('nextAdDueAt: interval by clock', () => {
  it('preloads a boundary a few seconds ahead', () => {
    expect(
      nextAdDueAt(interval(30, 'clock'), new Date(at(2026, 11, 29, 10, 29, 56)), null, null)
    ).toBe(at(2026, 11, 29, 10, 30))
  })

  it('is due right after the boundary', () => {
    expect(
      nextAdDueAt(interval(30, 'clock'), new Date(at(2026, 11, 29, 10, 30, 3)), null, null)
    ).toBe(at(2026, 11, 29, 10, 30))
  })

  it('waits for the next boundary when the window has passed', () => {
    expect(
      nextAdDueAt(interval(30, 'clock'), new Date(at(2026, 11, 29, 10, 30, 10)), null, null)
    ).toBe(at(2026, 11, 29, 11, 0))
  })

  it('returns a missed boundary as already due', () => {
    expect(
      nextAdDueAt(
        interval(30, 'clock'),
        new Date(at(2026, 11, 29, 10, 35)),
        at(2026, 11, 29, 10, 10),
        null
      )
    ).toBe(at(2026, 11, 29, 10, 30))
  })

  it('advances after a show on the boundary', () => {
    expect(
      nextAdDueAt(
        interval(30, 'clock'),
        new Date(at(2026, 11, 29, 10, 35)),
        at(2026, 11, 29, 10, 31),
        null
      )
    ).toBe(at(2026, 11, 29, 11, 0))
  })
})
