import type { AppSettings } from '../../shared/types'
import { getDb } from './db'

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
  radioDuringAds: false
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

  return result
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const statement = getDb().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )

  const transaction = getDb().transaction((entries: Array<[string, unknown]>) => {
    for (const [key, value] of entries) {
      statement.run(key, JSON.stringify(value))
    }
  })

  transaction(Object.entries(patch))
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
