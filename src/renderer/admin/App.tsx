import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type {
  AppSettings,
  Channel,
  HealthInfo,
  PlayerCommand,
  PlayerState,
  StatsSummary
} from '@shared/types'
import { api, ApiError, getToken, setToken } from '@renderer/lib/api'

type Screen = 'loading' | 'setup' | 'login' | 'app'

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-sky-500'
const buttonClass =
  'inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50'
const ghostButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 transition hover:border-slate-500 disabled:opacity-50'

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Неверный логин или пароль'
    }
    if (error.status === 429) {
      return 'Слишком много попыток. Подождите 5 минут'
    }
    return `Ошибка: ${error.message}`
  }
  return 'Не удалось выполнить запрос'
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('loading')

  useEffect(() => {
    let cancelled = false

    async function boot(): Promise<void> {
      if (getToken()) {
        try {
          await api.health()
          if (!cancelled) {
            setScreen('app')
          }
          return
        } catch {
          setToken(null)
        }
      }

      try {
        const status = await api.status()
        if (!cancelled) {
          setScreen(status.initialized ? 'login' : 'setup')
        }
      } catch {
        if (!cancelled) {
          setScreen('login')
        }
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  const handleLogout = useCallback(() => {
    setToken(null)
    setScreen('login')
  }, [])

  if (screen === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">Загрузка…</div>
    )
  }

  if (screen === 'setup') {
    return <AuthForm mode="setup" onDone={() => setScreen('app')} />
  }

  if (screen === 'login') {
    return <AuthForm mode="login" onDone={() => setScreen('app')} />
  }

  return <Dashboard onLogout={handleLogout} />
}

function AuthForm({ mode, onDone }: { mode: 'login' | 'setup'; onDone: () => void }) {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setError(null)

    if (mode === 'setup' && password !== confirm) {
      setError('Пароли не совпадают')
      return
    }
    if (password.length < 8) {
      setError('Пароль должен быть не короче 8 символов')
      return
    }

    setBusy(true)
    try {
      const result =
        mode === 'setup'
          ? await api.setup(login.trim(), password)
          : await api.login(login.trim(), password)
      setToken(result.token)
      onDone()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl"
      >
        <div>
          <h1 className="text-xl font-semibold text-white">FF Player</h1>
          <p className="mt-1 text-sm text-slate-400">
            {mode === 'setup'
              ? 'Первый запуск: создайте учётную запись администратора'
              : 'Вход в панель управления'}
          </p>
        </div>

        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wide text-slate-400">Логин</span>
          <input
            className={inputClass}
            value={login}
            onChange={(event) => setLogin(event.target.value)}
            autoComplete="username"
            minLength={3}
            required
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wide text-slate-400">Пароль</span>
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
            minLength={8}
            required
          />
        </label>

        {mode === 'setup' && (
          <label className="block space-y-1">
            <span className="text-xs uppercase tracking-wide text-slate-400">Повторите пароль</span>
            <input
              className={inputClass}
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
        )}

        {error && <p className="text-sm text-rose-400">{error}</p>}

        <button type="submit" className={`${buttonClass} w-full`} disabled={busy}>
          {busy ? 'Подождите…' : mode === 'setup' ? 'Создать аккаунт' : 'Войти'}
        </button>
      </form>
    </div>
  )
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [player, setPlayer] = useState<PlayerState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [healthData, channelData, settingsData, statsData] = await Promise.all([
        api.health(),
        api.channels(),
        api.settings(),
        api.stats()
      ])
      setHealth(healthData)
      setPlayer(healthData.player)
      setChannels(channelData)
      setSettings(settingsData)
      setStats(statsData)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onLogout()
        return
      }
      setError(errorText(err))
    }
  }, [onLogout])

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

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true)
    try {
      await action()
      setError(null)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function addChannel(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!name.trim() || !url.trim()) {
      return
    }

    await run(async () => {
      await api.createChannel({ name: name.trim(), url: url.trim() })
      setName('')
      setUrl('')
      await refresh()
    })
  }

  async function removeChannel(channel: Channel): Promise<void> {
    if (!window.confirm(`Удалить канал «${channel.name}»?`)) {
      return
    }
    await run(async () => {
      await api.deleteChannel(channel.id)
      await refresh()
    })
  }

  function command(value: PlayerCommand): void {
    void run(() => api.playerCommand(value))
  }

  function updateSettings(patch: Partial<AppSettings>): void {
    void run(async () => {
      setSettings(await api.updateSettings(patch))
    })
  }

  const isPlaying = player?.playing ?? false

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 px-6 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold">FF Player</h1>
            <p className="text-xs text-slate-400">
              Панель управления · версия {health?.version ?? '—'}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <span
              className={`inline-flex items-center gap-2 text-sm ${
                isPlaying ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${isPlaying ? 'bg-emerald-400' : 'bg-slate-500'}`}
              />
              {isPlaying ? 'В эфире' : 'Остановлен'}
            </span>
            <button type="button" className={ghostButtonClass} onClick={onLogout}>
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-6 py-6 lg:grid-cols-3">
        {error && (
          <div className="rounded-xl border border-rose-900 bg-rose-950/50 px-4 py-3 text-sm text-rose-300 lg:col-span-3">
            {error}
          </div>
        )}

        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm uppercase tracking-wide text-slate-400">Сейчас в эфире</h2>
              <p className="mt-1 text-2xl font-semibold">
                {player?.channelName ?? 'Канал не выбран'}
              </p>
            </div>
            <div className="text-right text-xs text-slate-400">
              <p>Громкость: {Math.round((player?.volume ?? 0) * 100)}%</p>
              <p>{player?.adPlaying ? 'Идёт реклама' : 'Реклама не активна'}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() => command({ type: 'play' })}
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
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Статистика за 7 дней</h2>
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
            Детальная статистика появится после подключения рекламного движка.
          </p>
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm uppercase tracking-wide text-slate-400">Каналы</h2>
            <span className="text-xs text-slate-500">{channels.length} шт.</span>
          </div>

          <ul className="divide-y divide-slate-800">
            {channels.length === 0 && (
              <li className="py-6 text-center text-sm text-slate-500">
                Пока нет каналов. Добавьте первую HLS-ссылку ниже.
              </li>
            )}
            {channels.map((channel) => (
              <li key={channel.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{channel.name}</p>
                  <p className="truncate text-xs text-slate-500">{channel.url}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className={ghostButtonClass}
                    disabled={busy}
                    onClick={() =>
                      command({
                        type: 'channel',
                        channelId: channel.id,
                        channelName: channel.name,
                        channelUrl: channel.url
                      })
                    }
                  >
                    В эфир
                  </button>
                  <button
                    type="button"
                    className={ghostButtonClass}
                    disabled={busy}
                    onClick={() => void removeChannel(channel)}
                  >
                    Удалить
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <form onSubmit={addChannel} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto]">
            <input
              className={inputClass}
              placeholder="Название"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
            <input
              className={inputClass}
              placeholder="https://example.com/stream.m3u8"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
            />
            <button type="submit" className={buttonClass} disabled={busy}>
              Добавить
            </button>
          </form>
        </section>

        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Настройки</h2>

          {settings && (
            <div className="space-y-3 text-sm">
              <Toggle
                label="Реклама включена"
                checked={settings.adsEnabled}
                onChange={(value) => updateSettings({ adsEnabled: value })}
              />
              <Toggle
                label="Киоск-режим"
                checked={settings.kiosk}
                onChange={(value) => updateSettings({ kiosk: value })}
              />
              <Toggle
                label="Автозапуск"
                checked={settings.autoStart}
                onChange={(value) => updateSettings({ autoStart: value })}
              />
              <Toggle
                label="Ночной режим экрана"
                checked={settings.screenBlank}
                onChange={(value) => updateSettings({ screenBlank: value })}
              />

              <div className="rounded-lg bg-slate-950/60 p-3 text-xs text-slate-400">
                Панель: порт <span className="font-mono text-slate-200">{settings.panelPort}</span>.
                Изменение порта применяется после перезапуска приложения.
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function Toggle({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="text-slate-300">{label}</span>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-slate-600 bg-slate-800"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours === 0) {
    return `${minutes} мин`
  }
  return `${hours} ч ${minutes} мин`
}
