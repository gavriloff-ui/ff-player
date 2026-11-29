import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AppSettings } from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import { buttonClass, cardClass, errorText, inputClass } from './ui'

export default function SettingsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [port, setPort] = useState('7575')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await api.settings()
      setSettings(data)
      setPort(String(data.panelPort))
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
  }, [refresh])

  async function patch(value: Partial<AppSettings>): Promise<void> {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await api.updateSettings(value)
      setSettings(updated)
      setPort(String(updated.panelPort))
      setNotice('Настройки сохранены')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function savePort(event: FormEvent): Promise<void> {
    event.preventDefault()
    const value = Number(port)
    if (!Number.isInteger(value) || value < 1024 || value > 65535) {
      setError('Порт должен быть числом от 1024 до 65535')
      return
    }
    await patch({ panelPort: value })
  }

  async function changePassword(event: FormEvent): Promise<void> {
    event.preventDefault()
    setError(null)
    setNotice(null)

    if (newPassword.length < 8) {
      setError('Новый пароль должен быть не короче 8 символов')
      return
    }
    if (newPassword !== confirm) {
      setError('Пароли не совпадают')
      return
    }

    setBusy(true)
    try {
      await api.changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirm('')
      setNotice('Пароль изменён')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  if (!settings) {
    return <div className="text-sm text-slate-400">Загрузка настроек…</div>
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-900 bg-rose-950/50 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-900 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Показ рекламы</h2>
        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Рекламный движок</span>
            <span className="block text-xs text-slate-500">
              Автоматический показ роликов по расписанию кампаний
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.adsEnabled}
            disabled={busy}
            onChange={(event) => void patch({ adsEnabled: event.target.checked })}
          />
        </label>
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Экран и запуск</h2>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Киоск-режим</span>
            <span className="block text-xs text-slate-500">Полноэкранный режим без рамок</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.kiosk}
            disabled={busy}
            onChange={(event) => void patch({ kiosk: event.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Автозапуск</span>
            <span className="block text-xs text-slate-500">Запускать при входе в Windows</span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.autoStart}
            disabled={busy}
            onChange={(event) => void patch({ autoStart: event.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Гасить экран ночью</span>
            <span className="block text-xs text-slate-500">
              Отключать вывод изображения по расписанию
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.screenBlank}
            disabled={busy}
            onChange={(event) => void patch({ screenBlank: event.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Выключать монитор</span>
            <span className="block text-xs text-slate-500">
              Переводить монитор в спящий режим вместе с ночным расписанием (Windows)
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.monitorPower}
            disabled={busy}
            onChange={(event) => void patch({ monitorPower: event.target.checked })}
          />
        </label>
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Панель управления</h2>
        <form onSubmit={savePort} className="flex flex-wrap items-end gap-3">
          <label className="w-40 space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Порт
            <input
              className={inputClass}
              type="number"
              min={1024}
              max={65535}
              value={port}
              onChange={(event) => setPort(event.target.value)}
            />
          </label>
          <button type="submit" className={buttonClass} disabled={busy}>
            Сохранить порт
          </button>
        </form>
        <p className="text-xs text-slate-500">
          Новый порт применится после перезапуска приложения. Адрес панели:
          http://&lt;ip-экрана&gt;:{settings.panelPort}
        </p>
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Смена пароля</h2>
        <form onSubmit={changePassword} className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Текущий пароль
            <input
              className={inputClass}
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Новый пароль
            <input
              className={inputClass}
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Повторите пароль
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
          <div className="sm:col-span-3">
            <button type="submit" className={buttonClass} disabled={busy}>
              Изменить пароль
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
