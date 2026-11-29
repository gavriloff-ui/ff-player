import { BrowserWindow, app } from 'electron'
import { join } from 'node:path'
import { getSettings } from './services/settings'

let mainWindow: BrowserWindow | null = null

export function createMainWindow(): BrowserWindow {
  const settings = getSettings()
  const isDev = !app.isPackaged
  const kiosk = settings.kiosk && !isDev

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    show: false,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    frame: !kiosk,
    fullscreen: kiosk,
    kiosk,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return
    }

    if (input.key === 'F11') {
      mainWindow?.setFullScreen(!mainWindow.isFullScreen())
      event.preventDefault()
    }

    if (input.control && input.shift && input.key.toLowerCase() === 'q') {
      app.quit()
    }
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/player/index.html`)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/player/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  return mainWindow
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}
