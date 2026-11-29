import type {
  AppSettings,
  AuthStatus,
  Channel,
  HealthInfo,
  LoginResult,
  PlayerCommand,
  StatsSummary
} from '@shared/types'

const API_BASE = import.meta.env.DEV ? 'http://localhost:7575' : ''

let token: string | null = localStorage.getItem('ff_token')

export function getToken(): string | null {
  return token
}

export function setToken(value: string | null): void {
  token = value
  if (value) {
    localStorage.setItem('ff_token', value)
  } else {
    localStorage.removeItem('ff_token')
  }
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)

  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers })

  if (!response.ok) {
    let message = response.statusText || 'request_failed'
    try {
      const data = (await response.json()) as { error?: string }
      if (data.error) {
        message = data.error
      }
    } catch {
      // Ignore non-JSON error bodies.
    }
    if (response.status === 401) {
      setToken(null)
    }
    throw new ApiError(response.status, message)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const api = {
  status: () => request<AuthStatus>('/api/auth/status'),

  setup: (login: string, password: string) =>
    request<LoginResult>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ login, password })
    }),

  login: (login: string, password: string) =>
    request<LoginResult>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login, password })
    }),

  health: () => request<HealthInfo>('/api/health'),

  channels: () => request<Channel[]>('/api/channels'),

  createChannel: (input: { name: string; url: string }) =>
    request<Channel>('/api/channels', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  deleteChannel: (id: string) =>
    request<{ ok: true }>(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  playerCommand: (command: PlayerCommand) =>
    request<{ ok: true }>('/api/player/command', {
      method: 'POST',
      body: JSON.stringify(command)
    }),

  settings: () => request<AppSettings>('/api/settings'),

  updateSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  stats: (from?: Date, to?: Date) => {
    const params = new URLSearchParams()
    if (from) params.set('from', from.toISOString())
    if (to) params.set('to', to.toISOString())
    const query = params.toString()
    return request<StatsSummary>(`/api/stats/summary${query ? `?${query}` : ''}`)
  },

  wsUrl: (value: string) => {
    const base = import.meta.env.DEV
      ? 'ws://localhost:7575'
      : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
    return `${base}/ws?token=${encodeURIComponent(value)}`
  }
}
