import type { Schedule } from '@shared/types'
import { ApiError } from '@renderer/lib/api'

export const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-sky-500'

export const buttonClass =
  'inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50'

export const ghostButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 transition hover:border-slate-500 disabled:opacity-50'

export const dangerButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-rose-900 px-3 py-2 text-sm text-rose-300 transition hover:border-rose-600 disabled:opacity-50'

export const dangerSolidButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50'

export const cardClass = 'space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5'

export const labelClass = 'space-y-1 text-xs uppercase tracking-wide text-slate-400'

export const WEEK_DAYS = [
  { value: 1, label: 'Пн' },
  { value: 2, label: 'Вт' },
  { value: 3, label: 'Ср' },
  { value: 4, label: 'Чт' },
  { value: 5, label: 'Пт' },
  { value: 6, label: 'Сб' },
  { value: 0, label: 'Вс' }
]

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 401:
        return 'Сессия истекла. Войдите снова'
      case 409:
        return 'Плеер занят или канал не выбран'
      case 413:
        return 'Файл слишком большой'
      case 429:
        return 'Слишком много попыток. Подождите 5 минут'
      default:
        break
    }

    const messages: Record<string, string> = {
      unsupported_format: 'Неподдерживаемый формат файла',
      no_video_stream: 'В файле нет видеодорожки',
      invalid_duration: 'Не удалось определить длительность',
      ingest_failed: 'Ошибка обработки файла',
      asset_not_found: 'Ролик не найден',
      schedule_not_found: 'Расписание не найдено',
      campaign_not_found: 'Кампания не найдена',
      player_busy_or_idle: 'Плеер занят или канал не выбран'
    }
    return messages[error.message] ?? `Ошибка: ${error.message}`
  }

  return 'Не удалось выполнить запрос'
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours === 0) {
    return `${minutes} мин`
  }
  return `${hours} ч ${minutes} мин`
}

export function formatAdDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return minutes > 0 ? `${minutes}:${String(seconds).padStart(2, '0')}` : `${seconds} с`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} КБ`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
}

export function formatDate(iso: string | null): string {
  if (!iso) {
    return '—'
  }
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function daysToMask(days: number[]): number {
  return days.reduce((mask, day) => mask | (1 << day), 0)
}

export function maskToDays(mask: number): number[] {
  return WEEK_DAYS.filter((day) => (mask & (1 << day.value)) !== 0).map((day) => day.value)
}

export function daysLabel(mask: number): string {
  if (mask === 127) {
    return 'каждый день'
  }
  return WEEK_DAYS.filter((day) => (mask & (1 << day.value)) !== 0)
    .map((day) => day.label)
    .join(', ')
}

export function scheduleSummary(schedule: Schedule | null): string {
  if (!schedule) {
    return 'только вручную'
  }

  if (schedule.kind === 'ad_interval') {
    const config = schedule.config as { everyMinutes?: number; anchor?: string }
    const anchor = config.anchor === 'clock' ? 'по часам' : 'от старта эфира'
    return `каждые ${config.everyMinutes ?? '?'} мин (${anchor})`
  }

  if (schedule.kind === 'ad_cron') {
    const config = schedule.config as { times?: string[]; days?: number[] }
    const days = (config.days ?? []).map(
      (day) => WEEK_DAYS.find((item) => item.value === day)?.label ?? ''
    )
    return `${(config.times ?? []).join(', ')} · ${days.join(', ')}`
  }

  if (schedule.kind === 'screen_on' || schedule.kind === 'screen_off') {
    const config = schedule.config as { times?: string[]; days?: number[] }
    const days = (config.days ?? []).map(
      (day) => WEEK_DAYS.find((item) => item.value === day)?.label ?? ''
    )
    return `${(config.times ?? []).join(', ')} · ${days.join(', ')}`
  }

  return 'только вручную'
}
