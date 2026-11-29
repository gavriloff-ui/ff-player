import type { CronScheduleConfig, Schedule } from '../../shared/types'
import { listSchedules, logSystemEvent } from './ads/repository'
import { setMonitorPower } from './monitor'
import { sendPlayerCommand, updatePlayerState } from './playerBridge'
import { getSettings } from './settings'

const TICK_MS = 1000

function minuteKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}T${date.getHours()}:${date.getMinutes()}`
}

function isScreenSchedule(schedule: Schedule): boolean {
  return schedule.kind === 'screen_on' || schedule.kind === 'screen_off'
}

function lastOccurrence(schedule: Schedule, now: Date): number | null {
  const config = schedule.config as CronScheduleConfig
  if (!Array.isArray(config.times) || !Array.isArray(config.days)) {
    return null
  }

  let best: number | null = null

  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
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
      if (at <= now.getTime() && (best === null || at > best)) {
        best = at
      }
    }
  }

  return best
}

class ScreenScheduler {
  private timer: NodeJS.Timeout | null = null
  private lastRun = new Map<string, string>()
  private blank = false
  private source: 'schedule' | 'manual' | null = null

  start(): void {
    if (this.timer) {
      return
    }
    this.refresh()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  isBlank(): boolean {
    return this.blank
  }

  /** Manual control from the panel bypasses the night-mode toggle until the next schedule. */
  setBlank(blank: boolean): void {
    this.source = 'manual'
    this.apply(blank)
    logSystemEvent('info', blank ? 'screen_off' : 'screen_on', 'screen changed manually')
  }

  /** Recomputes the current screen state from the most recent schedule occurrence. */
  refresh(): void {
    if (!getSettings().screenBlank) {
      if (this.source !== 'manual') {
        this.apply(false)
      }
      return
    }

    const now = new Date()
    let latest: { at: number; blank: boolean } | null = null

    for (const schedule of listSchedules()) {
      if (!schedule.enabled || !isScreenSchedule(schedule)) {
        continue
      }
      const at = lastOccurrence(schedule, now)
      if (at !== null && (latest === null || at > latest.at)) {
        latest = { at, blank: schedule.kind === 'screen_off' }
      }
    }

    if (latest) {
      this.source = 'schedule'
      this.apply(latest.blank)
    } else if (this.source !== 'manual') {
      this.source = 'schedule'
      this.apply(false)
    }
  }

  private tick(): void {
    if (!getSettings().screenBlank) {
      if (this.source !== 'manual') {
        this.apply(false)
      }
      return
    }

    const now = new Date()
    const key = minuteKey(now)
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

    for (const schedule of listSchedules()) {
      if (!schedule.enabled || !isScreenSchedule(schedule)) {
        continue
      }

      const config = schedule.config as CronScheduleConfig
      if (!Array.isArray(config.times) || !Array.isArray(config.days)) {
        continue
      }
      if (!config.days.includes(now.getDay()) || !config.times.includes(hhmm)) {
        continue
      }
      if (this.lastRun.get(schedule.id) === key) {
        continue
      }

      this.lastRun.set(schedule.id, key)
      this.source = 'schedule'
      this.apply(schedule.kind === 'screen_off')
      logSystemEvent(
        'info',
        schedule.kind === 'screen_off' ? 'screen_off' : 'screen_on',
        schedule.kind === 'screen_off' ? 'screen turned off by schedule' : 'screen turned on by schedule',
        { scheduleId: schedule.id, name: schedule.name }
      )
    }
  }

  private apply(blank: boolean): void {
    if (this.blank === blank) {
      return
    }

    this.blank = blank
    updatePlayerState({ screenBlank: blank })
    sendPlayerCommand({ type: 'screen', blank })

    if (getSettings().monitorPower) {
      setMonitorPower(!blank)
    }
  }
}

export const screenScheduler = new ScreenScheduler()
