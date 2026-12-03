import type {
  AdAsset,
  AdStatsRow,
  AppSettings,
  AuthStatus,
  Campaign,
  CampaignDraft,
  CampaignWithRelations,
  Channel,
  ChannelCheckResult,
  ChannelImportResult,
  HealthInfo,
  LoginResult,
  MailTestResult,
  PlayerCommand,
  PlayerState,
  RadioImportResult,
  RadioStation,
  Schedule,
  ScheduleDraft,
  StatsDailyPoint,
  StatsSummary,
  SystemEvent,
  UpdateStatus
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

export interface UploadProgress {
  loaded: number
  total: number
  percent: number
}

/** Uploads multipart data via XHR so the browser can report real upload progress. */
function uploadWithProgress<T>(
  path: string,
  body: FormData,
  onProgress?: (progress: UploadProgress) => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}${path}`)
    xhr.responseType = 'text'
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    }

    xhr.upload.onprogress = (event: ProgressEvent): void => {
      if (!onProgress) {
        return
      }
      const total = event.lengthComputable ? event.total : 0
      const percent = total > 0 ? Math.min(100, Math.round((event.loaded / total) * 100)) : 0
      onProgress({ loaded: event.loaded, total, percent })
    }

    xhr.onload = (): void => {
      let payload: unknown
      if (xhr.responseText) {
        try {
          payload = JSON.parse(xhr.responseText) as unknown
        } catch {
          payload = xhr.responseText
        }
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        if (xhr.status === 401) {
          setToken(null)
        }
        const message =
          payload && typeof payload === 'object' && 'error' in payload
            ? String((payload as { error?: unknown }).error)
            : xhr.statusText || 'request_failed'
        reject(new ApiError(xhr.status || 0, message))
        return
      }

      resolve(payload as T)
    }

    xhr.onerror = (): void => reject(new ApiError(0, 'network_error'))
    xhr.onabort = (): void => reject(new ApiError(0, 'upload_aborted'))

    xhr.send(body)
  })
}

export function mediaUrl(relative: string): string {
  const segments = relative
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
  return `${API_BASE}/media/ads/${segments.join('/')}`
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

  changePassword: (currentPassword: string, newPassword: string) =>
    request<LoginResult>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    }),

  health: () => request<HealthInfo>('/api/health'),

  channels: () => request<Channel[]>('/api/channels'),

  createChannel: (input: { name: string; url: string; logo?: string | null }) =>
    request<Channel>('/api/channels', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  updateChannel: (
    id: string,
    patch: Partial<Pick<Channel, 'name' | 'url' | 'logo' | 'enabled'>>
  ) =>
    request<Channel>(`/api/channels/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  checkChannel: (id: string) =>
    request<ChannelCheckResult>(`/api/channels/${encodeURIComponent(id)}/check`, {
      method: 'POST'
    }),

  importChannels: (content: string) =>
    request<ChannelImportResult>('/api/channels/import', {
      method: 'POST',
      body: JSON.stringify({ content })
    }),

  deleteChannel: (id: string) =>
    request<{ ok: true }>(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  radioStations: () => request<RadioStation[]>('/api/radio/stations'),

  createRadioStation: (input: { name: string; url: string; logo?: string | null; genre?: string | null }) =>
    request<RadioStation>('/api/radio/stations', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  importRadio: (content: string) =>
    request<RadioImportResult>('/api/radio/import', {
      method: 'POST',
      body: JSON.stringify({ content })
    }),

  channelChecks: () => request<Record<string, ChannelCheckResult>>('/api/channels/checks'),

  restoreChannel: () => request<{ ok: true }>('/api/player/command', {
    method: 'POST',
    body: JSON.stringify({ type: 'restore' })
  }),

  updateRadioStation: (
    id: string,
    patch: Partial<Pick<RadioStation, 'name' | 'url' | 'logo' | 'genre' | 'enabled'>>
  ) =>
    request<RadioStation>(`/api/radio/stations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  deleteRadioStation: (id: string) =>
    request<{ ok: true }>(`/api/radio/stations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  reorderRadio: (ids: string[]) =>
    request<RadioStation[]>('/api/radio/reorder', {
      method: 'POST',
      body: JSON.stringify({ ids })
    }),

  playRadioStation: (id: string) =>
    request<AppSettings>(`/api/radio/stations/${encodeURIComponent(id)}/play`, { method: 'POST' }),

  stopRadio: () => request<AppSettings>('/api/radio/stop', { method: 'POST' }),

  playerState: () => request<PlayerState>('/api/player/state'),

  playerCommand: (command: PlayerCommand) =>
    request<{ ok: true }>('/api/player/command', {
      method: 'POST',
      body: JSON.stringify(command)
    }),

  blankScreen: () => request<{ ok: true }>('/api/screen/blank', { method: 'POST' }),

  wakeScreen: () => request<{ ok: true }>('/api/screen/wake', { method: 'POST' }),

  settings: () => request<AppSettings>('/api/settings'),

  uploadRadioTrack: (
    file: File,
    onProgress?: (progress: UploadProgress) => void
  ): Promise<RadioStation> => {
    const form = new FormData()
    form.append('file', file, file.name)
    return uploadWithProgress<RadioStation>(
      `/api/radio/upload?name=${encodeURIComponent(file.name.replace(/\.[^.]+$/, ''))}`,
      form,
      onProgress
    )
  },

  sendMailTest: () => request<MailTestResult>('/api/mail/test', { method: 'POST' }),

  sendMailReport: (from: Date, to: Date) =>
    request<MailTestResult>('/api/mail/report', {
      method: 'POST',
      body: JSON.stringify({ from: from.toISOString(), to: to.toISOString() })
    }),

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

  ads: () => request<AdAsset[]>('/api/ads'),

  statsAds: (from?: Date, to?: Date) => {
    const params = new URLSearchParams()
    if (from) params.set('from', from.toISOString())
    if (to) params.set('to', to.toISOString())
    const query = params.toString()
    return request<AdStatsRow[]>(`/api/stats/ads${query ? `?${query}` : ''}`)
  },

  statsDaily: (from?: Date, to?: Date) => {
    const params = new URLSearchParams()
    if (from) params.set('from', from.toISOString())
    if (to) params.set('to', to.toISOString())
    const query = params.toString()
    return request<StatsDailyPoint[]>(`/api/stats/daily${query ? `?${query}` : ''}`)
  },

  logs: (limit = 100) => request<SystemEvent[]>(`/api/logs?limit=${limit}`),

  updateStatus: () => request<UpdateStatus>('/api/update'),

  checkUpdate: () => request<UpdateStatus>('/api/update/check', { method: 'POST' }),

  installUpdate: () => request<{ ok: true }>('/api/update/install', { method: 'POST' }),

  exportStats: async (from: Date, to: Date): Promise<void> => {
    const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })
    const headers = new Headers()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }

    const response = await fetch(`${API_BASE}/api/stats/export.csv?${params.toString()}`, {
      headers
    })
    if (!response.ok) {
      throw new ApiError(response.status, 'export_failed')
    }

    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ad-plays.csv'
    link.click()
    URL.revokeObjectURL(url)
  },

  uploadAd: (
    file: File,
    name: string,
    durationSec: number,
    onProgress?: (progress: UploadProgress) => void
  ) => {
    const form = new FormData()
    form.append('file', file)
    const params = new URLSearchParams({ name, durationSec: String(durationSec) })
    return uploadWithProgress<AdAsset>(`/api/ads/upload?${params.toString()}`, form, onProgress)
  },

  renameAd: (id: string, name: string) =>
    request<AdAsset>(`/api/ads/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ name })
    }),

  deleteAd: (id: string) =>
    request<{ ok: true }>(`/api/ads/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  playAdNow: (assetId: string, campaignId: string | null = null) =>
    request<{ ok: true }>('/api/ads/play-now', {
      method: 'POST',
      body: JSON.stringify({ assetId, campaignId })
    }),

  campaigns: () => request<CampaignWithRelations[]>('/api/campaigns'),

  createCampaign: (input: CampaignDraft) =>
    request<Campaign>('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  updateCampaign: (id: string, patch: Partial<CampaignDraft>) =>
    request<Campaign>(`/api/campaigns/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  deleteCampaign: (id: string) =>
    request<{ ok: true }>(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  schedules: () => request<Schedule[]>('/api/schedules'),

  createSchedule: (input: ScheduleDraft) =>
    request<Schedule>('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(input)
    }),

  updateSchedule: (id: string, patch: Partial<ScheduleDraft>) =>
    request<Schedule>(`/api/schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch)
    }),

  deleteSchedule: (id: string) =>
    request<{ ok: true }>(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  wsUrl: (value: string) => {
    const base = import.meta.env.DEV
      ? 'ws://localhost:7575'
      : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
    return `${base}/ws?token=${encodeURIComponent(value)}`
  }
}
