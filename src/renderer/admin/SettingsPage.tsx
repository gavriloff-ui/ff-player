import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AppSettings, UpdateStatus } from '@shared/types'
import { api, ApiError, setToken } from '@renderer/lib/api'
import { buttonClass, cardClass, errorText, formatDate, ghostButtonClass, inputClass } from './ui'
import { useConfirm } from './ConfirmDialog'

const UPDATE_LABELS: Record<UpdateStatus['state'], string> = {
  disabled: 'недоступно',
  idle: 'готово к проверке',
  checking: 'проверка',
  available: 'есть обновление',
  downloading: 'загрузка',
  ready: 'готово к установке',
  current: 'актуальная версия',
  error: 'ошибка'
}

function updateTone(state: UpdateStatus['state']): string {
  if (state === 'ready' || state === 'current') {
    return 'text-emerald-300'
  }
  if (state === 'error') {
    return 'text-rose-300'
  }
  if (state === 'disabled') {
    return 'text-slate-400'
  }
  return 'text-sky-300'
}

export default function SettingsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [port, setPort] = useState('7575')
  const [radioUrl, setRadioUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')

  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [updateBusy, setUpdateBusy] = useState(false)

  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const data = await api.settings()
      setSettings(data)
      setPort(String(data.panelPort))
      setRadioUrl(data.radioUrl ?? '')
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

  useEffect(() => {
    let active = true

    async function pull(): Promise<void> {
      try {
        const data = await api.updateStatus()
        if (active) {
          setUpdate(data)
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized()
        }
      }
    }

    void pull()
    const timer = setInterval(() => void pull(), 5000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [onUnauthorized])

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

  async function saveRadio(event: FormEvent): Promise<void> {
    event.preventDefault()
    const value = radioUrl.trim()
    if (value) {
      try {
        new URL(value)
      } catch {
        setError('Укажите корректный URL радиопотока')
        return
      }
    }
    await patch({ radioUrl: value || null, radioEnabled: Boolean(value) })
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
      const result = await api.changePassword(currentPassword, newPassword)
      setToken(result.token)
      setCurrentPassword('')
      setNewPassword('')
      setConfirm('')
      setNotice('Пароль изменён. Все другие сессии завершены')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function installReadyUpdate(): Promise<void> {
    if (
      !(await askConfirm({
        title: 'Установить обновление?',
        message: 'Приложение перезапустится, чтобы применить обновление.',
        confirmLabel: 'Установить',
        danger: false
      }))
    ) {
      return
    }

    setUpdateBusy(true)
    setError(null)
    setNotice(null)
    try {
      await api.installUpdate()
      setNotice('Установка обновления. Приложение перезапустится…')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setUpdateBusy(false)
    }
  }

  async function checkUpdates(): Promise<void> {
    setUpdateBusy(true)
    setError(null)
    setNotice(null)
    try {
      setUpdate(await api.checkUpdate())
      setNotice('Проверка обновлений запущена')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setUpdateBusy(false)
    }
  }

  if (!settings) {
    return <div className="text-sm text-slate-400">Загрузка настроек…</div>
  }

  return (
    <div className="space-y-6">
      {confirmDialog}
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
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Онлайн-радио</h2>
        <p className="text-xs text-slate-500">
          Заменяет звук IPTV, сохраняя картинку канала. Во время рекламы радио приглушается.
        </p>
        <form onSubmit={saveRadio} className="flex flex-wrap gap-3">
          <input
            className={`${inputClass} min-w-0 flex-1`}
            type="url"
            placeholder="https://radio.example/stream.mp3 или .m3u8"
            value={radioUrl}
            onChange={(event) => setRadioUrl(event.target.value)}
            disabled={busy}
          />
          <button type="submit" className={buttonClass} disabled={busy}>
            Сохранить и включить
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy || !settings.radioUrl}
            onClick={() => void patch({ radioEnabled: !settings.radioEnabled })}
          >
            {settings.radioEnabled ? 'Выключить радио' : 'Включить радио'}
          </button>
          <button
            type="button"
            className={ghostButtonClass}
            disabled={busy || !settings.radioUrl}
            onClick={() => {
              setRadioUrl('')
              void patch({ radioUrl: null, radioEnabled: false })
            }}
          >
            Удалить URL
          </button>
        </form>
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Обновления</h2>
          {update && (
            <span className={`text-xs ${updateTone(update.state)}`}>
              {UPDATE_LABELS[update.state]}
            </span>
          )}
        </div>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Автоматическая проверка</span>
            <span className="block text-xs text-slate-500">
              Проверять обновления при запуске и каждые 6 часов
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.autoUpdate}
            disabled={busy}
            onChange={(event) => void patch({ autoUpdate: event.target.checked })}
          />
        </label>

        {update && (
          <div className="space-y-3 rounded-lg bg-slate-950/60 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                Текущая версия: <strong>{update.currentVersion}</strong>
              </span>
              {update.availableVersion && update.availableVersion !== update.currentVersion && (
                <span>
                  Доступна: <strong>{update.availableVersion}</strong>
                </span>
              )}
            </div>

            {update.state === 'downloading' && (
              <div className="h-2 overflow-hidden rounded bg-slate-800">
                <div
                  className="h-2 rounded bg-sky-500 transition-all"
                  style={{ width: `${update.progress}%` }}
                />
              </div>
            )}

            {update.message && <p className="text-xs text-slate-400">{update.message}</p>}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={ghostButtonClass}
                disabled={
                  updateBusy || update.state === 'checking' || update.state === 'downloading'
                }
                onClick={() => void checkUpdates()}
              >
                Проверить обновления
              </button>

              {update.state === 'ready' && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={updateBusy}
                  onClick={() => void installReadyUpdate()}
                >
                  Установить и перезапустить
                </button>
              )}
            </div>

            {update.checkedAt && (
              <p className="text-[11px] text-slate-500">
                Последняя проверка: {formatDate(update.checkedAt)}
              </p>
            )}
          </div>
        )}

        <p className="text-xs text-slate-500">
          Скачанное обновление устанавливается при закрытии приложения или сразу по кнопке.
          В dev-режиме автообновление недоступно.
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
