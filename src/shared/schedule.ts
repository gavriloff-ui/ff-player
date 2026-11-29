export function parseTimeToMinutes(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (!match) {
    throw new Error(`Invalid time value: ${value}`)
  }
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Checks whether the given local date falls inside a time window.
 * Supports overnight windows, e.g. 22:00 -> 06:00.
 */
export function isWithinWindow(date: Date, days: number[], from: string, to: string): boolean {
  if (days.length === 0) {
    return false
  }

  const day = date.getDay()
  const minutes = date.getHours() * 60 + date.getMinutes()
  const start = parseTimeToMinutes(from)
  const end = parseTimeToMinutes(to)

  if (start === end) {
    return days.includes(day)
  }

  if (start < end) {
    return days.includes(day) && minutes >= start && minutes < end
  }

  const previousDay = (day + 6) % 7
  return (days.includes(day) && minutes >= start) || (days.includes(previousDay) && minutes < end)
}

/**
 * Returns milliseconds until the next interval tick.
 * The interval is anchored at anchorMs (e.g. playback start or the top of the hour).
 */
export function nextIntervalDelayMs(nowMs: number, everyMinutes: number, anchorMs: number): number {
  if (!Number.isFinite(everyMinutes) || everyMinutes <= 0) {
    throw new Error('everyMinutes must be a positive number')
  }

  const period = everyMinutes * 60_000
  if (nowMs < anchorMs) {
    return anchorMs - nowMs
  }

  const elapsed = (nowMs - anchorMs) % period
  return elapsed === 0 ? 0 : period - elapsed
}
