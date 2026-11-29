import { app } from 'electron'
import type { ProgressInfo, UpdateInfo } from 'electron-updater'
import type { UpdateStatus } from '../../shared/types'
import { logSystemEvent } from './ads/repository'
import { getSettings } from './settings'

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const STARTUP_DELAY_MS = 30_000

type AutoUpdaterInstance = typeof import('electron-updater').autoUpdater
type ElectronUpdaterModule = typeof import('electron-updater')

let updater: AutoUpdaterInstance | null = null
let initPromise: Promise<AutoUpdaterInstance> | null = null
let interval: NodeJS.Timeout | null = null
let startupTimer: NodeJS.Timeout | null = null

let status: UpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  availableVersion: null,
  downloadedVersion: null,
  progress: 0,
  message: null,
  checkedAt: null
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

function updateStatus(patch: Partial<UpdateStatus>): void {
  status = { ...status, ...patch }
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message
  }
  return String(error)
}

function handleError(error: unknown): void {
  const message = describeError(error)
  updateStatus({ state: 'error', message, checkedAt: new Date().toISOString() })
  logSystemEvent('warn', 'update_error', 'update check failed', { error: message })
}

function resolveAutoUpdater(module: ElectronUpdaterModule): AutoUpdaterInstance {
  const defaultExport = (module as unknown as { default?: Partial<ElectronUpdaterModule> }).default
  const instance = module.autoUpdater ?? defaultExport?.autoUpdater
  if (!instance) {
    throw new Error('electron-updater autoUpdater is unavailable')
  }
  return instance
}

async function ensureUpdater(): Promise<AutoUpdaterInstance> {
  if (updater) {
    return updater
  }

  if (!initPromise) {
    initPromise = (async () => {
      const module = await import('electron-updater')
      const autoUpdater = resolveAutoUpdater(module)

      autoUpdater.autoDownload = true
      autoUpdater.autoInstallOnAppQuit = true
      autoUpdater.allowPrerelease = false

      autoUpdater.on('checking-for-update', () => {
        updateStatus({ state: 'checking', message: 'Проверка обновлений…', progress: 0 })
      })

      autoUpdater.on('update-available', (info: UpdateInfo) => {
        updateStatus({
          state: 'available',
          availableVersion: info.version,
          message: 'Найдено обновление, идёт загрузка…'
        })
        logSystemEvent('info', 'update_available', 'update available', { version: info.version })
      })

      autoUpdater.on('update-not-available', () => {
        updateStatus({
          state: 'current',
          availableVersion: null,
          progress: 0,
          message: 'Установлена последняя версия',
          checkedAt: new Date().toISOString()
        })
      })

      autoUpdater.on('download-progress', (progress: ProgressInfo) => {
        updateStatus({
          state: 'downloading',
          progress: Math.max(0, Math.min(100, Math.round(progress.percent))),
          message: `Загрузка обновления: ${Math.round(progress.percent)}%`
        })
      })

      autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
        updateStatus({
          state: 'ready',
          availableVersion: info.version,
          downloadedVersion: info.version,
          progress: 100,
          message: 'Обновление скачано и готово к установке'
        })
        logSystemEvent('info', 'update_downloaded', 'update downloaded', { version: info.version })
      })

      autoUpdater.on('error', handleError)

      updater = autoUpdater
      return autoUpdater
    })()
  }

  return initPromise
}

export async function checkForUpdates(trigger: 'manual' | 'auto' = 'manual'): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    updateStatus({
      state: 'disabled',
      message: 'Автообновление доступно только в установленной версии'
    })
    return status
  }

  try {
    const instance = await ensureUpdater()
    updateStatus({
      state: 'checking',
      message: trigger === 'manual' ? 'Проверка обновлений…' : null,
      checkedAt: new Date().toISOString()
    })
    await instance.checkForUpdates()
  } catch (error) {
    handleError(error)
  }

  return status
}

export function installUpdate(): boolean {
  if (!updater || status.state !== 'ready') {
    return false
  }

  logSystemEvent('info', 'update_install', 'installing update', {
    version: status.downloadedVersion
  })
  setTimeout(() => {
    updater?.quitAndInstall(true, true)
  }, 500)
  return true
}

export async function startUpdater(): Promise<void> {
  status.currentVersion = app.getVersion()

  if (!app.isPackaged) {
    updateStatus({
      state: 'disabled',
      message: 'Автообновление доступно только в установленной версии'
    })
    return
  }

  if (interval) {
    return
  }

  try {
    await ensureUpdater()
  } catch (error) {
    handleError(error)
    return
  }

  const scheduleCheck = (): void => {
    if (getSettings().autoUpdate) {
      void checkForUpdates('auto')
    }
  }

  startupTimer = setTimeout(scheduleCheck, STARTUP_DELAY_MS)
  interval = setInterval(scheduleCheck, CHECK_INTERVAL_MS)
}

export function stopUpdater(): void {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (interval) {
    clearInterval(interval)
    interval = null
  }
}
