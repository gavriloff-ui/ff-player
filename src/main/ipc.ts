import { ipcMain } from 'electron'
import type { AdPlayerEvent, PlayerState } from '../shared/types'
import { adEngine } from './services/ads/engine'
import { getPlayerState, updatePlayerState } from './services/playerBridge'
import { getRestoreChannel, rememberChannel } from './services/channels'
import { getPanelInfo } from './services/network'
import { getSettings } from './services/settings'

export function registerIpc(): void {
  ipcMain.handle('player:get-state', () => getPlayerState())

  ipcMain.handle('player:report', (_event, patch: Partial<PlayerState>) => {
    updatePlayerState(patch ?? {})
    return true
  })

  ipcMain.handle('ad:event', (_event, event: AdPlayerEvent) => {
    adEngine.handlePlayerEvent(event)
    return true
  })

  ipcMain.handle('app:settings', () => getSettings())

  ipcMain.handle('app:panel-info', () => getPanelInfo())

  ipcMain.handle('player:restore-channel', () => getRestoreChannel())

  // The player itself reports the channel it just started, so the remembered
  // channel survives restarts even if the panel request was cut off.
  ipcMain.handle('player:remember-channel', (_event, channelId: string) => {
    rememberChannel(channelId)
    return true
  })

  ipcMain.handle('channel:checks', () => getPlayerState().channelChecks)
}
