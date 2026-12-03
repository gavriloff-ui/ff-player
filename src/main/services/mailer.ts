import { logger } from './logger'
import { getSettings } from './settings'
import { sendReportMail } from '../api/routes/mail'

const STARTUP_DELAY_MS = 5 * 60 * 1000
const TICK_MS = 60 * 1000

let timer: NodeJS.Timeout | null = null
let startupTimer: NodeJS.Timeout | null = null
let lastSentKey: string | null = null

function localStamp(date: Date): { time: string; day: string } {
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const day = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  return { time, day }
}

async function sendDailyReport(): Promise<void> {
  const settings = getSettings()
  if (!settings.mailEnabled || !settings.mailAutoDaily) {
    return
  }

  const now = new Date()
  const stamp = localStamp(now)
  if (stamp.time !== settings.mailDailyTime || lastSentKey === stamp.day) {
    return
  }

  // Report on the last 24 hours ending now.
  const to = now
  const from = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  lastSentKey = stamp.day

  try {
    const recipients = await sendReportMail({
      from: from.toISOString(),
      to: to.toISOString()
    })
    logger().info({ recipients }, 'daily report sent')
  } catch (error) {
    logger().warn({ error: (error as Error).message }, 'daily report failed')
  }
}

/** Sends the statistics report once a day at the configured time. */
export const mailScheduler = {
  start(): void {
    if (timer) return
    timer = setInterval(() => void sendDailyReport(), TICK_MS)
    // Do not fire immediately at start-up: wait for the network to settle.
    startupTimer = setTimeout(() => void sendDailyReport(), STARTUP_DELAY_MS)
  },

  stop(): void {
    if (timer) clearInterval(timer)
    if (startupTimer) clearTimeout(startupTimer)
    timer = null
    startupTimer = null
  }
}
