import { useCallback, useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import type {
  AdStatsRow,
  HealthInfo,
  PlayerCommand,
  PlayerState,
  StatsDailyPoint,
  StatsSummary
} from '@shared/types'
import { api, ApiError, getToken } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  errorText,
  formatDuration,
  ghostButtonClass
} from './ui'

const DAY_MS = 24 * 60 * 60 * 1000

function resolveRange(period: 'today' | '7' | '30'): { from: Date; to: Date } {
  const to = new Date()
  const from =
    period === 'today'
      ? new Date(to.getFullYear(), to.getMonth(), to.getDate())
      : new Date(to.getTime() - (period === '30' ? 30 : 7) * DAY_MS)
  return { from, to }
}

function formatDay(value: string): string {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1).toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit'
  })
}

export default function OverviewPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [adStats, setAdStats] = useState<AdStatsRow[]>([])
  const [daily, setDaily] = useState<StatsDailyPoint[]>([])
  const [player, setPlayer] = useState<PlayerState | null>(null)
  const [period, setPeriod] = useState<'today' | '7' | '30'>('7')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const { from, to } = resolveRange(period)

    try {
      const [healthData, statsData, adStatsData, dailyData] = await Promise.all([
        api.health(),
        api.stats(from, to),
        api.statsAds(from, to),
        api.statsDaily(from, to)
      ])
      setHealth(healthData)
      setPlayer(healthData.player)
      setStats(statsData)
      setAdStats(adStatsData)
      setDaily(dailyData)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorText(err))
    }
  }, [onUnauthorized, period])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), 15000)
    return () => clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    const token = getToken()
    if (!token) {
      return
    }

    const socket = new WebSocket(api.wsUrl(token))
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as {
          type: string
          payload: PlayerState
        }
        if (message.type === 'state') {
          setPlayer(message.payload)
        }
      } catch {
        // Ignore malformed messages.
      }
    }

    return () => socket.close()
  }, [])

  async function command(value: PlayerCommand): Promise<void> {
    setBusy(true)
    try {
      await api.playerCommand(value)
      // With a channel already selected "play" resumes it; otherwise the last
      // channel used before a restart is put back on air.
      if (value.type === 'play' && !player?.channelId) {
        await api.restoreChannel().catch(() => undefined)
      }
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function screen(value: 'blank' | 'wake'): Promise<void> {
    setBusy(true)
    try {
      if (value === 'blank') {
        await api.blankScreen()
      } else {
        await api.wakeScreen()
      }
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function sendByMail(): Promise<void> {
    setBusy(true)
    try {
      const { from, to } = resolveRange(period)
      const result = await api.sendMailReport(from, to)
      setNotice(`Отчёт отправлен на ${result.recipients === 1 ? 'адрес' : 'адреса'} получателей`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function exportCsv(): Promise<void> {
    setBusy(true)
    try {
      const { from, to } = resolveRange(period)
      await api.exportStats(from, to)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const isPlaying = player?.playing ?? false

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {error && (
        <div className="rounded-xl border border-rose-900 bg-rose-950/50 px-4 py-3 text-sm text-rose-300 lg:col-span-3">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-900 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-300 lg:col-span-3">
          {notice}
        </div>
      )}

      <section className={`${cardClass} lg:col-span-2`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm uppercase tracking-wide text-slate-400">Сейчас в эфире</h2>
            <p className="mt-1 flex items-center gap-3 text-2xl font-semibold">
              {player?.channelLogo && (
                <img
                  key={player.channelLogo}
                  src={player.channelLogo}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded-lg bg-slate-800 object-contain p-1"
                  onError={(event) => {
                    event.currentTarget.style.display = 'none'
                  }}
                />
              )}
              <span className="truncate">{player?.channelName ?? 'Канал не выбран'}</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Версия {health?.version ?? '—'} · uptime {formatUptime(health?.uptimeSec ?? 0)}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm ${
              isPlaying ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${isPlaying ? 'bg-emerald-400' : 'bg-slate-500'}`}
            />
            {isPlaying ? 'В эфире' : 'Остановлен'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => command({ type: 'play' })}
            title="Включить эфир: продолжение или последний канал после перезапуска"
          >
            ▶ Играть
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() => command({ type: 'pause' })}
          >
            ❚❚ Пауза
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() => command({ type: 'stop' })}
          >
            ■ Стоп
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() =>
              command({
                type: 'volume',
                volume: Math.max(0, Math.round(((player?.volume ?? 0.8) - 0.1) * 10) / 10)
              })
            }
          >
            − Громкость
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() =>
              command({
                type: 'volume',
                volume: Math.min(1, Math.round(((player?.volume ?? 0.8) + 0.1) * 10) / 10)
              })
            }
          >
            + Громкость
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() => void screen('blank')}
          >
            Погасить экран
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy}
            onClick={() => void screen('wake')}
          >
            Включить экран
          </button>
        </div>

        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <div className="rounded-lg bg-slate-950/60 p-3">
            <p className="text-xs text-slate-400">Громкость</p>
            <p className="mt-1 text-lg font-semibold">{Math.round((player?.volume ?? 0) * 100)}%</p>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <p className="text-xs text-slate-400">Реклама</p>
            <p className="mt-1 text-lg font-semibold">
              {player?.adPlaying ? 'Идёт показ' : health?.adsEnabled ? 'Включена' : 'Выключена'}
            </p>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <p className="text-xs text-slate-400">Экран</p>
            <p className="mt-1 text-lg font-semibold">
              {player?.screenBlank ? 'Выключен' : 'Включён'}
            </p>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <p className="text-xs text-slate-400">Канал</p>
            <p className="mt-1 truncate text-lg font-semibold">{player?.channelId ? 'выбран' : '—'}</p>
          </div>
        </div>
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Статистика</h2>
          <div className="flex gap-1">
            {(
              [
                { id: 'today', label: 'Сегодня' },
                { id: '7', label: '7 дней' },
                { id: '30', label: '30 дней' }
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id)}
                className={`rounded-lg px-2 py-1 text-xs ${
                  period === item.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void sendByMail()}
              disabled={busy}
              title="Отправить HTML-отчёт за выбранный период на почту"
              className="rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            >
              Почта
            </button>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={busy}
              className="rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700 disabled:opacity-50"
            >
              CSV
            </button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-slate-950/60 p-3">
            <dt className="text-xs text-slate-400">Показы рекламы</dt>
            <dd className="mt-1 text-xl font-semibold">{stats?.adPlays ?? 0}</dd>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <dt className="text-xs text-slate-400">Досмотры</dt>
            <dd className="mt-1 text-xl font-semibold">{stats?.adCompleted ?? 0}</dd>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <dt className="text-xs text-slate-400">Время в эфире</dt>
            <dd className="mt-1 text-xl font-semibold">
              {formatDuration(stats?.watchSeconds ?? 0)}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-950/60 p-3">
            <dt className="text-xs text-slate-400">Ошибки</dt>
            <dd className="mt-1 text-xl font-semibold">{stats?.errors ?? 0}</dd>
          </div>
        </dl>
        <p className="text-xs text-slate-500">
          Показы фиксируются автоматически при каждом запуске ролика.
        </p>
      </section>

      <section className={`${cardClass} lg:col-span-3`}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Динамика показов</h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={daily.map((point) => ({ ...point, label: formatDay(point.date) }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                allowDecimals={false}
                stroke="#64748b"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: 12,
                  color: '#e2e8f0'
                }}
                labelStyle={{ color: '#94a3b8' }}
              />
              <Legend />
              <Bar dataKey="plays" name="Показы" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" name="Досмотры" fill="#22c55e" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className={`${cardClass} lg:col-span-3`}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Показы по роликам</h2>
        {adStats.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            За выбранный период показов не было.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Ролик</th>
                  <th className="pb-2 pr-4 font-medium">Показы</th>
                  <th className="pb-2 pr-4 font-medium">Досмотры</th>
                  <th className="pb-2 font-medium">Время показа</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {adStats.map((row) => (
                  <tr key={row.assetId}>
                    <td className="py-2 pr-4">{row.name}</td>
                    <td className="py-2 pr-4">{row.plays}</td>
                    <td className="py-2 pr-4">{row.completed}</td>
                    <td className="py-2">{formatDuration(row.watchSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function formatUptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`
}
