import { ipcMain } from 'electron'
import type { PlayerState } from '../shared/types'
import { getPlayerState, updatePlayerState } from './services/playerBridge'
import { getSettings } from './services/settings'

export function registerIpc(): void {
  ipcMain.handle('player:get-state', () => getPlayerState())

  ipcMain.handle('player:report', (_event, patch: Partial<PlayerState>) => {
    updatePlayerState(patch ?? {})
    return true
  })

  ipcMain.handle('app:settings', () => getSettings())
}
