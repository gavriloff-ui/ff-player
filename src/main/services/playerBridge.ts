import type { BrowserWindow } from 'electron'
import type { PlayerCommand, PlayerState } from '../../shared/types'

type Listener = (state: PlayerState) => void

const listeners = new Set<Listener>()
let playerWindow: BrowserWindow | null = null

const state: PlayerState = {
  channelId: null,
  channelName: null,
  channelUrl: null,
  playing: false,
  muted: false,
  volume: 0.8,
  adPlaying: false,
  startedAt: null,
  updatedAt: new Date().toISOString()
}

export function setPlayerWindow(window: BrowserWindow | null): void {
  playerWindow = window
}

export function getPlayerWindow(): BrowserWindow | null {
  return playerWindow
}

export function getPlayerState(): PlayerState {
  return state
}

export function updatePlayerState(patch: Partial<PlayerState>): PlayerState {
  Object.assign(state, patch, { updatedAt: new Date().toISOString() })

  for (const listener of listeners) {
    listener(state)
  }

  return state
}

export function subscribePlayerState(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function sendPlayerCommand(command: PlayerCommand): void {
  playerWindow?.webContents.send('player:command', command)
}
