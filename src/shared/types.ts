export interface Channel {
  id: string
  name: string
  url: string
  logo: string | null
  sortOrder: number
  enabled: boolean
  createdAt: string
}

export interface ChannelImportResult {
  imported: number
  skipped: number
  invalid: number
}

export interface PanelInfo {
  port: number
  urls: string[]
}

export interface ChannelCheckResult {
  online: boolean
  status: number | null
  latencyMs: number | null
  checkedAt: string
  error: 'timeout' | 'network' | null
}

export interface RadioStation {
  id: string
  name: string
  url: string
  logo: string | null
  genre: string | null
  sortOrder: number
  enabled: boolean
  createdAt: string
}

export interface RadioImportResult {
  imported: number
  skipped: number
  invalid: number
}

export type AdAssetKind = 'video' | 'image'

export interface AdAsset {
  id: string
  name: string
  kind: AdAssetKind
  sourceFile: string
  playFile: string
  mime: string
  durationMs: number
  width: number | null
  height: number | null
  sizeBytes: number
  thumb: string | null
  createdAt: string
}

export type ScheduleKind = 'ad_interval' | 'ad_cron' | 'ad_manual' | 'screen_on' | 'screen_off'

export interface IntervalScheduleConfig {
  everyMinutes: number
  anchor: 'playback' | 'clock'
}

export interface CronScheduleConfig {
  times: string[]
  days: number[]
}

export type ScheduleConfig = IntervalScheduleConfig | CronScheduleConfig | Record<string, never>

export interface Schedule {
  id: string
  name: string
  kind: ScheduleKind
  config: ScheduleConfig
  enabled: boolean
  createdAt: string
}

export interface ScheduleDraft {
  name: string
  kind: ScheduleKind
  config: ScheduleConfig
  enabled: boolean
}

export interface Campaign {
  id: string
  name: string
  assetId: string
  scheduleId: string | null
  enabled: boolean
  priority: number
  weight: number
  startsAt: string | null
  endsAt: string | null
  daysMask: number
  timeFrom: string | null
  timeTo: string | null
  maxPerDay: number | null
  minGapMin: number | null
  createdAt: string
}

export interface CampaignWithRelations extends Campaign {
  asset: AdAsset
  items: CampaignItem[]
  schedule: Schedule | null
}

export interface CampaignItem {
  assetId: string
  asset: AdAsset
  sortOrder: number
  repeats: number
}

export interface CampaignDraft {
  name: string
  assetId: string
  scheduleId: string | null
  enabled: boolean
  priority: number
  weight: number
  startsAt: string | null
  endsAt: string | null
  daysMask: number
  timeFrom: string | null
  timeTo: string | null
  maxPerDay: number | null
  minGapMin: number | null
  items?: Array<{ assetId: string; repeats: number }>
}

export interface PlayerState {
  channelId: string | null
  channelName: string | null
  channelUrl: string | null
  channelLogo: string | null
  playing: boolean
  muted: boolean
  volume: number
  adPlaying: boolean
  screenBlank: boolean
  startedAt: string | null
  /** Last stream checks, keyed by channel id, so the panel keeps them. */
  channelChecks: Record<string, ChannelCheckResult>
  updatedAt: string
}

export interface AdPlayback {
  campaignId: string | null
  assetId: string
  name: string
  url: string
  durationMs: number
}

export type AdPlayerEventType = 'ended' | 'error' | 'stopped'

export interface AdPlayerEvent {
  type: AdPlayerEventType
  campaignId: string | null
  assetId: string
  watchedMs: number
  message?: string
}

export type PlayerCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'stop' }
  | { type: 'volume'; volume: number }
  | {
      type: 'channel'
      channelId: string
      channelName: string
      channelUrl: string
      channelLogo?: string | null
    }
  | { type: 'ad-prepare'; ad: AdPlayback }
  | { type: 'ad-play'; ad: AdPlayback }
  | { type: 'ad-stop' }
  | { type: 'screen'; blank: boolean }
  | { type: 'radio'; url: string | null; enabled: boolean }
  | { type: 'restore' }

export interface AppSettings {
  panelPort: number
  adsEnabled: boolean
  volume: number
  kiosk: boolean
  autoStart: boolean
  screenBlank: boolean
  monitorPower: boolean
  autoUpdate: boolean
  radioUrl: string | null
  radioEnabled: boolean
  restoreChannel: boolean
  lastChannelId: string | null
  radioDuringAds: boolean
  mailEnabled: boolean
  mailHost: string
  mailPort: number
  mailSecurity: string
  mailUser: string
  mailFrom: string
  mailTo: string
  mailAutoDaily: boolean
  mailDailyTime: string
  mailPasswordFingerprint: string | null
  continuousAds: boolean
  continuousAdsCampaignId: string | null
}

export interface MailTestResult {
  ok: true
  recipients: number
}

export interface HealthInfo {
  ok: true
  version: string
  uptimeSec: number
  player: PlayerState
  adsEnabled: boolean
}

export interface AuthStatus {
  initialized: boolean
}

export interface LoginResult {
  token: string
  login: string
}

export interface StatsSummary {
  from: string
  to: string
  adPlays: number
  adCompleted: number
  watchSeconds: number
  errors: number
}

export interface AdStatsRow {
  assetId: string
  name: string
  plays: number
  completed: number
  watchSeconds: number
}

export interface StatsDailyPoint {
  date: string
  plays: number
  completed: number
}

export interface SystemEvent {
  id: string
  level: 'info' | 'warn' | 'error'
  code: string
  message: string
  meta: unknown
  createdAt: string
}

export type UpdateState =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'current'
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  availableVersion: string | null
  downloadedVersion: string | null
  progress: number
  message: string | null
  checkedAt: string | null
}

export interface PlayerApi {
  getState: () => Promise<PlayerState>
  reportState: (patch: Partial<PlayerState>) => Promise<boolean>
  reportAdEvent: (event: AdPlayerEvent) => Promise<boolean>
  getSettings: () => Promise<AppSettings>
  getPanelInfo: () => Promise<PanelInfo>
  getRestoreChannel: () => Promise<Channel | null>
  rememberChannel: (channelId: string | null) => Promise<boolean>
  getChannelChecks: () => Promise<Record<string, ChannelCheckResult>>
  onState: (callback: (state: PlayerState) => void) => () => void
  onCommand: (callback: (command: PlayerCommand) => void) => () => void
}
