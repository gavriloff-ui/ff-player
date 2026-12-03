import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AdPlayerEvent,
  AppSettings,
  Channel,
  ChannelCheckResult,
  PanelInfo,
  PlayerApi,
  PlayerCommand,
  PlayerState
} from '../shared/types'

const api: PlayerApi = {
  getState: () => ipcRenderer.invoke('player:get-state') as Promise<PlayerState>,

  reportState: (patch) => ipcRenderer.invoke('player:report', patch) as Promise<boolean>,

  reportAdEvent: (event: AdPlayerEvent) =>
    ipcRenderer.invoke('ad:event', event) as Promise<boolean>,

  getSettings: () => ipcRenderer.invoke('app:settings') as Promise<AppSettings>,

  getPanelInfo: () => ipcRenderer.invoke('app:panel-info') as Promise<PanelInfo>,

  getRestoreChannel: () => ipcRenderer.invoke('player:restore-channel') as Promise<Channel | null>,

  rememberChannel: (channelId) =>
    ipcRenderer.invoke('player:remember-channel', channelId) as Promise<boolean>,

  getChannelChecks: () =>
    ipcRenderer.invoke('channel:checks') as Promise<Record<string, ChannelCheckResult>>,

  onState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: PlayerState): void => callback(state)
    ipcRenderer.on('player:state', listener)
    return () => {
      ipcRenderer.removeListener('player:state', listener)
    }
  },

  onCommand: (callback) => {
    const listener = (_event: IpcRendererEvent, command: PlayerCommand): void => callback(command)
    ipcRenderer.on('player:command', listener)
    return () => {
      ipcRenderer.removeListener('player:command', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
