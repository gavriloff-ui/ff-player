import type { AppSettings } from '../../shared/types'
import { getDb } from './db'

export const MAIL_PASSWORD_KEY = 'mailPassword'

export const DEFAULT_SETTINGS: AppSettings = {
  panelPort: 7575,
  adsEnabled: true,
  volume: 0.8,
  kiosk: true,
  autoStart: true,
  screenBlank: false,
  monitorPower: false,
  autoUpdate: true,
  radioUrl: null,
  radioEnabled: false,
  restoreChannel: true,
  lastChannelId: null,
  radioDuringAds: false,
  mailEnabled: false,
  mailHost: '',
  mailPort: 465,
  mailSecurity: 'tls',
  mailUser: '',
  mailFrom: '',
  mailTo: '',
  mailAutoDaily: false,
  mailDailyTime: '09:00',
  mailPasswordFingerprint: null,
  continuousAds: false,
  continuousAdsCampaignId: null
}

export function getSettings(): AppSettings {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as Array<{
    key: string
    value: string
  }>
  const stored = new Map(rows.map((row) => [row.key, row.value]))
  const result: AppSettings = { ...DEFAULT_SETTINGS }

  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof AppSettings>) {
    const raw = stored.get(key)
    if (raw === undefined) {
      continue
    }
    try {
      ;(result as unknown as Record<string, unknown>)[key] = JSON.parse(raw)
    } catch {
      // Ignore malformed values and keep the default.
    }
  }

  if (result.mailSecurity !== 'starttls' && result.mailSecurity !== 'none') {
    result.mailSecurity = 'tls'
  }

  // The password itself never leaves the main process, only a fingerprint.
  const password = getSecret(MAIL_PASSWORD_KEY)
  result.mailPasswordFingerprint = password ? fingerprint(password) : null

  return result
}

function fingerprint(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16)
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const statement = getDb().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )

  const { mailPassword: _password, ...rest } = patch as Partial<AppSettings> & {
    mailPassword?: string
  }

  const transaction = getDb().transaction((entries: Array<[string, unknown]>) => {
    for (const [key, value] of entries) {
      statement.run(key, JSON.stringify(value))
    }
  })

  transaction(Object.entries(rest))
  return getSettings()
}

export function getSecret(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  if (!row) {
    return null
  }
  try {
    const parsed = JSON.parse(row.value) as unknown
    return typeof parsed === 'string' ? parsed : null
  } catch {
    return null
  }
}

export function setSecret(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(key, JSON.stringify(value))
}

export function setMailPassword(password: string): void {
  if (password) {
    setSecret(MAIL_PASSWORD_KEY, password)
  } else {
    getDb().prepare('DELETE FROM settings WHERE key = ?').run(MAIL_PASSWORD_KEY)
  }
}

/** Normalizes the mail host typed by the operator (strips scheme and path). */
export function normalizeMailHost(value: string): string {
  return value
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
}
