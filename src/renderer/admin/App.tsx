import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, getToken, setToken } from '@renderer/lib/api'
import { buttonClass, errorText, inputClass } from './ui'
import OverviewPage from './OverviewPage'
import ChannelsPage from './ChannelsPage'
import RadioPage from './RadioPage'
import AdsPage from './AdsPage'
import CampaignsPage from './CampaignsPage'
import SchedulesPage from './SchedulesPage'
import LogsPage from './LogsPage'
import SettingsPage from './SettingsPage'

type Screen = 'loading' | 'setup' | 'login' | 'app'

const TABS = [
  { id: 'overview', label: 'Обзор' },
  { id: 'channels', label: 'Каналы' },
  { id: 'radio', label: 'Радио' },
  { id: 'ads', label: 'Реклама' },
  { id: 'campaigns', label: 'Кампании' },
  { id: 'schedules', label: 'Расписания' },
  { id: 'logs', label: 'Журнал' },
  { id: 'settings', label: 'Настройки' }
] as const

type TabId = (typeof TABS)[number]['id']

export default function App() {
  const [screen, setScreen] = useState<Screen>('loading')
  const [tab, setTab] = useState<TabId>('overview')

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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 px-4 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold">FF Player</h1>
            <p className="text-xs text-slate-400">Панель управления</p>
          </div>
          <button type="button" className={buttonClass} onClick={handleLogout}>
            Выйти
          </button>
        </div>

        <nav className="mx-auto mt-4 flex max-w-6xl gap-1 overflow-x-auto">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm transition ${
                tab === item.id
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {tab === 'overview' && <OverviewPage onUnauthorized={handleLogout} />}
        {tab === 'channels' && <ChannelsPage onUnauthorized={handleLogout} />}
        {tab === 'radio' && <RadioPage onUnauthorized={handleLogout} />}
        {tab === 'ads' && <AdsPage onUnauthorized={handleLogout} />}
        {tab === 'campaigns' && <CampaignsPage onUnauthorized={handleLogout} />}
        {tab === 'schedules' && <SchedulesPage onUnauthorized={handleLogout} />}
        {tab === 'logs' && <LogsPage onUnauthorized={handleLogout} />}
        {tab === 'settings' && <SettingsPage onUnauthorized={handleLogout} />}
      </main>
    </div>
  )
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
