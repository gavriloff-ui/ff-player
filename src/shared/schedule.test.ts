import { describe, expect, it } from 'vitest'
import { isWithinWindow, nextIntervalDelayMs, parseTimeToMinutes } from './schedule'

describe('parseTimeToMinutes', () => {
  it('parses valid values', () => {
    expect(parseTimeToMinutes('00:00')).toBe(0)
    expect(parseTimeToMinutes('09:30')).toBe(570)
    expect(parseTimeToMinutes('23:59')).toBe(1439)
  })

  it('rejects invalid values', () => {
    expect(() => parseTimeToMinutes('24:00')).toThrow()
    expect(() => parseTimeToMinutes('9:00')).toThrow()
    expect(() => parseTimeToMinutes('12:60')).toThrow()
  })
})

describe('isWithinWindow', () => {
  // 2026-01-05 is a Monday (day 1).
  const mondayNoon = new Date(2026, 0, 5, 12, 0)
  const mondayLate = new Date(2026, 0, 5, 23, 0)
  const tuesdayEarly = new Date(2026, 0, 6, 5, 0)

  it('matches a regular daytime window', () => {
    expect(isWithinWindow(mondayNoon, [1], '09:00', '18:00')).toBe(true)
    expect(isWithinWindow(mondayNoon, [2], '09:00', '18:00')).toBe(false)
    expect(isWithinWindow(new Date(2026, 0, 5, 8, 59), [1], '09:00', '18:00')).toBe(false)
    expect(isWithinWindow(new Date(2026, 0, 5, 18, 0), [1], '09:00', '18:00')).toBe(false)
  })

  it('matches an overnight window on the starting day', () => {
    expect(isWithinWindow(mondayLate, [1], '22:00', '06:00')).toBe(true)
  })

  it('matches an overnight window on the following day', () => {
    expect(isWithinWindow(tuesdayEarly, [1], '22:00', '06:00')).toBe(true)
    expect(isWithinWindow(tuesdayEarly, [2], '22:00', '06:00')).toBe(false)
  })

  it('treats equal bounds as an all-day window', () => {
    expect(isWithinWindow(mondayNoon, [1], '00:00', '00:00')).toBe(true)
    expect(isWithinWindow(mondayNoon, [2], '00:00', '00:00')).toBe(false)
  })
})

describe('nextIntervalDelayMs', () => {
  const minute = 60_000

  it('returns the remaining time inside a period', () => {
    expect(nextIntervalDelayMs(25 * minute, 10, 0)).toBe(5 * minute)
  })

  it('returns zero exactly on the tick', () => {
    expect(nextIntervalDelayMs(20 * minute, 10, 0)).toBe(0)
  })

  it('waits for a future anchor', () => {
    expect(nextIntervalDelayMs(5 * minute, 10, 10 * minute)).toBe(5 * minute)
  })

  it('rejects non-positive intervals', () => {
    expect(() => nextIntervalDelayMs(0, 0, 0)).toThrow()
  })
})
