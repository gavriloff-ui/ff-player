import type {
  CronScheduleConfig,
  IntervalScheduleConfig,
  ScheduleConfig,
  ScheduleKind
} from './types'

export const AD_TRIGGER_WINDOW_MS = 5000

interface TimingSchedule {
  kind: ScheduleKind
  enabled: boolean
  config: ScheduleConfig
}

/**
 * Returns the timestamp of the nearest ad show that has not happened yet
 * (or the boundary that is currently due), or null if the schedule never fires.
 */
export function nextAdDueAt(
  schedule: TimingSchedule,
  now: Date,
  last: number | null,
  startedAt: string | null
): number | null {
  if (!schedule.enabled) {
    return null
  }

  if (schedule.kind === 'ad_cron') {
    const config = schedule.config as CronScheduleConfig
    if (!Array.isArray(config.times) || !Array.isArray(config.days)) {
      return null
    }

    const threshold = last ?? 0
    const nowMs = now.getTime()
    let best: number | null = null

    for (let offset = 0; offset < 8; offset += 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
      if (!config.days.includes(day.getDay())) {
        continue
      }

      for (const time of config.times) {
        const [hours, minutes] = time.split(':').map(Number)
        if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
          continue
        }
        const at = new Date(
          day.getFullYear(),
          day.getMonth(),
          day.getDate(),
          hours,
          minutes
        ).getTime()

        if (at <= threshold) {
          continue
        }
        if (at < nowMs - 60_000) {
          continue
        }
        if (best === null || at < best) {
          best = at
        }
      }
    }

    return best
  }

  if (schedule.kind === 'ad_interval') {
    const config = schedule.config as IntervalScheduleConfig
    if (!config.everyMinutes) {
      return null
    }

    const period = config.everyMinutes * 60_000

    if (config.anchor === 'playback') {
      const anchor = startedAt ? Date.parse(startedAt) : Number.NaN
      if (!Number.isFinite(anchor)) {
        return null
      }
      return Math.max(last ?? 0, anchor) + period
    }

    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

    if (last === null) {
      const elapsed = now.getTime() - dayStart
      const index = Math.floor(elapsed / period)
      const boundary = dayStart + index * period
      if (elapsed - index * period <= AD_TRIGGER_WINDOW_MS) {
        return boundary
      }
      return dayStart + (index + 1) * period
    }

    return dayStart + (Math.floor((last - dayStart) / period) + 1) * period
  }

  return null
}
