import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (...args: unknown[]) => void

const fake = vi.hoisted(() => {
  const handlers = new Map<string, Handler[]>()
  const installCalls: Array<[boolean, boolean]> = []

  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: true,
    checkCalls: 0,
    installCalls,
    handlers,
    on(event: string, handler: Handler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    emit(event: string, payload?: unknown) {
      for (const handler of handlers.get(event) ?? []) {
        handler(payload)
      }
    },
    async checkForUpdates() {
      this.checkCalls += 1
      this.emit('checking-for-update')
    },
    quitAndInstall(silent: boolean, runAfter: boolean) {
      installCalls.push([silent, runAfter])
    }
  }
})

vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getVersion: () => '0.3.0'
  }
}))

vi.mock('electron-updater', () => ({ autoUpdater: fake, default: { autoUpdater: fake } }))

vi.mock('./ads/repository', () => ({ logSystemEvent: vi.fn() }))

vi.mock('./settings', () => ({ getSettings: () => ({ autoUpdate: true }) }))

let updater: typeof import('./updater')

beforeEach(async () => {
  vi.resetModules()
  fake.handlers.clear()
  fake.checkCalls = 0
  fake.installCalls.length = 0
  updater = await import('./updater')
})

describe('updater', () => {
  it('tracks checking, download progress and readiness', async () => {
    await updater.checkForUpdates('manual')
    expect(fake.checkCalls).toBe(1)
    expect(updater.getUpdateStatus().state).toBe('checking')

    fake.emit('update-available', { version: '0.4.0' })
    expect(updater.getUpdateStatus().state).toBe('available')
    expect(updater.getUpdateStatus().availableVersion).toBe('0.4.0')

    fake.emit('download-progress', { percent: 42.6 })
    expect(updater.getUpdateStatus().state).toBe('downloading')
    expect(updater.getUpdateStatus().progress).toBe(43)

    fake.emit('update-downloaded', { version: '0.4.0' })
    expect(updater.getUpdateStatus().state).toBe('ready')
    expect(updater.getUpdateStatus().progress).toBe(100)

    vi.useFakeTimers()
    expect(updater.installUpdate()).toBe(true)
    vi.runAllTimers()
    vi.useRealTimers()

    expect(fake.installCalls).toEqual([[true, true]])
  })

  it('reports the current version when no update exists', async () => {
    await updater.checkForUpdates('auto')
    fake.emit('update-not-available')
    expect(updater.getUpdateStatus().state).toBe('current')
    expect(updater.getUpdateStatus().message).toBe('Установлена последняя версия')
  })

  it('surfaces errors and refuses installation', async () => {
    await updater.checkForUpdates('manual')
    fake.emit('error', new Error('network is unreachable'))

    const status = updater.getUpdateStatus()
    expect(status.state).toBe('error')
    expect(status.message).toBe('network is unreachable')
    expect(updater.installUpdate()).toBe(false)
    expect(fake.installCalls).toHaveLength(0)
  })
})
