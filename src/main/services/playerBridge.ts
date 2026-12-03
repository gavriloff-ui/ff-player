import type { BrowserWindow } from 'electron'
import type { PlayerCommand, PlayerState } from '../../shared/types'
import { trackPlayerState } from './sessions'

type Listener = (state: PlayerState) => void

const listeners = new Set<Listener>()
let playerWindow: BrowserWindow | null = null

const state: PlayerState = {
  channelId: null,
  channelName: null,
  channelUrl: null,
  channelLogo: null,
  playing: false,
  muted: false,
  volume: 0.8,
  adPlaying: false,
  screenBlank: false,
  startedAt: null,
  channelChecks: {},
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
  trackPlayerState(state)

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

/**
 * Commands are delivered through both the `player:command` IPC event, which
 * preload turns into a callback, and a DOM event dispatched here. Windows
 * reloaded in the dev server can lose the IPC binding but keep the old
 * listener, so the player sees every command at least once.
 */
export function sendPlayerCommand(command: PlayerCommand): void {
  const contents = playerWindow?.webContents
  if (!contents || contents.isDestroyed()) return
  void contents
    .executeJavaScript(
      `window.dispatchEvent(new CustomEvent('ff-player:command', { detail: ${JSON.stringify(command)} }))`
    )
    .catch(() => undefined)
}
