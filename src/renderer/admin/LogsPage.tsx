import { useCallback, useEffect, useState } from 'react'
import type { SystemEvent } from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import { cardClass, errorText, formatDate } from './ui'

const LEVEL_STYLES: Record<SystemEvent['level'], string> = {
  info: 'bg-sky-500/10 text-sky-300 border-sky-900',
  warn: 'bg-amber-500/10 text-amber-300 border-amber-900',
  error: 'bg-rose-500/10 text-rose-300 border-rose-900'
}

const LEVEL_LABELS: Record<SystemEvent['level'], string> = {
  info: 'инфо',
  warn: 'внимание',
  error: 'ошибка'
}

const FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'warn', label: 'Внимание' },
  { id: 'error', label: 'Ошибки' }
] as const

type FilterId = (typeof FILTERS)[number]['id']

export default function LogsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [events, setEvents] = useState<SystemEvent[]>([])
  const [filter, setFilter] = useState<FilterId>('all')
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setEvents(await api.logs(200))
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorText(err))
    }
  }, [onUnauthorized])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 15_000)
    return () => clearInterval(timer)
  }, [refresh])

  const visible =
    filter === 'all'
      ? events
      : events.filter((event) => (filter === 'warn' ? event.level !== 'info' : event.level === 'error'))

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Журнал событий</h2>
          <p className="text-xs text-slate-500">
            Обновляется автоматически каждые 15 секунд
          </p>
        </div>
        <div className="flex gap-1">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-lg px-2 py-1 text-xs transition ${
                filter === item.id
                  ? 'bg-slate-700 text-slate-100'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}

      {visible.length === 0 ? (
        <p className="text-sm text-slate-500">Событий пока нет</p>
      ) : (
        <ul className="space-y-2">
          {visible.map((event) => (
            <li
              key={event.id}
              className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wide ${LEVEL_STYLES[event.level]}`}
                  >
                    {LEVEL_LABELS[event.level]}
                  </span>
                  <span className="font-mono text-xs text-slate-400">{event.code}</span>
                </div>
                <p className="break-words text-sm text-slate-200">{event.message}</p>
                {event.meta !== null && event.meta !== undefined && (
                  <p className="break-all font-mono text-[11px] text-slate-500">
                    {JSON.stringify(event.meta)}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-xs text-slate-500">
                {formatDate(event.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
