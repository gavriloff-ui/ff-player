import { app, powerSaveBlocker } from 'electron'
import type { FastifyInstance } from 'fastify'
import { startApiServer } from './api/server'
import { registerIpc } from './ipc'
import { closeDb, initDb } from './services/db'
import { logger } from './services/logger'
import { setPlayerWindow, updatePlayerState } from './services/playerBridge'
import { getSettings } from './services/settings'
import { createMainWindow, getMainWindow } from './window'

let apiServer: FastifyInstance | null = null
let powerBlockerId: number | null = null

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const window = getMainWindow()
    if (window) {
      if (window.isMinimized()) {
        window.restore()
      }
      window.show()
      window.focus()
    }
  })

  app
    .whenReady()
    .then(async () => {
      initDb()
      registerIpc()

      const settings = getSettings()
      updatePlayerState({ volume: settings.volume })

      const window = createMainWindow()
      setPlayerWindow(window)

      if (settings.autoStart && app.isPackaged && process.platform === 'win32') {
        app.setLoginItemSettings({ openAtLogin: true })
      }

      powerBlockerId = powerSaveBlocker.start('prevent-display-sleep')

      try {
        apiServer = await startApiServer()
      } catch (error) {
        logger().error({ error }, 'failed to start the control panel')
      }

      logger().info('application started')
    })
    .catch((error) => {
      console.error(error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('activate', () => {
    if (!getMainWindow()) {
      const window = createMainWindow()
      setPlayerWindow(window)
    }
  })

  app.on('before-quit', () => {
    if (powerBlockerId !== null) {
      powerSaveBlocker.stop(powerBlockerId)
      powerBlockerId = null
    }
    if (apiServer) {
      void apiServer.close().catch(() => undefined)
      apiServer = null
    }
    closeDb()
  })
}
