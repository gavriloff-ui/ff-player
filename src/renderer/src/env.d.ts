import type { PlayerApi } from '@shared/types'

declare global {
  interface Window {
    api: PlayerApi
  }
}

export {}
