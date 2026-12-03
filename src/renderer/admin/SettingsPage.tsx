import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AppSettings, UpdateStatus } from '@shared/types'
import { splitRecipients } from '@shared/mail'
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
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')

  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [updateBusy, setUpdateBusy] = useState(false)

  const [mail, setMail] = useState({
    host: '',
    port: '465',
    security: 'tls' as AppSettings['mailSecurity'],
    user: '',
    password: '',
    from: '',
    to: '',
    dailyTime: '09:00'
  })
  const [mailBusy, setMailBusy] = useState(false)
  const [recipientDraft, setRecipientDraft] = useState('')

  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const data = await api.settings()
      setSettings(data)
      setPort(String(data.panelPort))
      setMail((current) => ({
        ...current,
        host: data.mailHost,
        port: String(data.mailPort),
        security: data.mailSecurity as AppSettings['mailSecurity'],
        user: data.mailUser,
        from: data.mailFrom,
        to: data.mailTo,
        dailyTime: data.mailDailyTime
      }))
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

  const recipients = splitRecipients(mail.to)

  function setRecipients(next: string[]): void {
    setMail((current) => ({ ...current, to: next.join(', ') }))
  }

  function addRecipients(): void {
    const added = splitRecipients(recipientDraft).filter((value) => !recipients.includes(value))
    if (added.length === 0) {
      setRecipientDraft('')
      return
    }
    setRecipients([...recipients, ...added])
    setRecipientDraft('')
  }

  function removeRecipient(address: string): void {
    setRecipients(recipients.filter((value) => value !== address))
  }

  async function saveMail(event: FormEvent): Promise<void> {
    event.preventDefault()
    const portValue = Number(mail.port)
    if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
      setError('Порт почтового сервера должен быть от 1 до 65535')
      return
    }
    if (!mail.host.trim()) {
      setError('Укажите адрес почтового сервера')
      return
    }
    if (!mail.from.trim()) {
      setError('Укажите адрес отправителя')
      return
    }

    setMailBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await api.updateSettings({
        mailHost: mail.host.trim(),
        mailPort: portValue,
        mailSecurity: mail.security,
        mailUser: mail.user.trim(),
        mailFrom: mail.from.trim(),
        mailTo: mail.to.trim(),
        mailDailyTime: mail.dailyTime,
        ...(mail.password ? { mailPassword: mail.password } : {})
      } as Partial<AppSettings>)
      setSettings(updated)
      setMail((current) => ({ ...current, password: '' }))
      setNotice('Почтовые настройки сохранены')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setMailBusy(false)
    }
  }

  async function sendTestMail(): Promise<void> {
    setMailBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await api.sendMailTest()
      setNotice(`Тестовый отчёт отправлен (${result.recipients})`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setMailBusy(false)
    }
  }

  async function clearMailPassword(): Promise<void> {
    setMailBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await api.updateSettings({ mailPassword: '' } as Partial<AppSettings>)
      setSettings(updated)
      setNotice('Пароль почты удалён')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setMailBusy(false)
    }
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

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Продолжать радио во время рекламы</span>
            <span className="block text-xs text-slate-500">
              Музыка станции играет фоном, если у ролика нет звука; со звуком ролика радио
              ставится на паузу
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.radioDuringAds}
            disabled={busy}
            onChange={(event) => void patch({ radioDuringAds: event.target.checked })}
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
            <span className="block text-sm font-medium">Возвращаться к последнему каналу</span>
            <span className="block text-xs text-slate-500">
              После перезапуска приложения или экрана включать канал, который был в эфире
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.restoreChannel}
            disabled={busy}
            onChange={(event) => void patch({ restoreChannel: event.target.checked })}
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Отчёты на почту</h2>
          {settings.mailPasswordFingerprint && (
            <span className="text-xs text-emerald-300">пароль сохранён</span>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Отчёт формируется в HTML: показы, досмотры, время в эфире, ролики по дням и ошибки.
          Для Яндекса, Mail.ru и Gmail используйте пароль приложения, выданный почтовым сервисом.
        </p>

        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Отправка отчётов включена</span>
            <span className="block text-xs text-slate-500">
              Кнопка «Почта» на странице «Обзор» и ежедневная отправка
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-sky-600"
            checked={settings.mailEnabled}
            disabled={busy || mailBusy}
            onChange={(event) => void patch({ mailEnabled: event.target.checked })}
          />
        </label>

        <form onSubmit={saveMail} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            SMTP-сервер
            <input
              className={inputClass}
              value={mail.host}
              onChange={(event) => setMail((current) => ({ ...current, host: event.target.value }))}
              placeholder="smtp.yandex.ru"
              autoComplete="off"
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Порт и шифрование
            <div className="flex gap-2">
              <input
                className={inputClass}
                type="number"
                min={1}
                max={65535}
                value={mail.port}
                onChange={(event) =>
                  setMail((current) => ({ ...current, port: event.target.value }))
                }
              />
              <select
                className={inputClass}
                value={mail.security}
                onChange={(event) =>
                  setMail((current) => ({
                    ...current,
                    security: event.target.value as AppSettings['mailSecurity']
                  }))
                }
              >
                <option value="tls">SSL/TLS (465)</option>
                <option value="starttls">STARTTLS (587)</option>
                <option value="none">Без шифрования</option>
              </select>
            </div>
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Логин
            <input
              className={inputClass}
              value={mail.user}
              onChange={(event) => setMail((current) => ({ ...current, user: event.target.value }))}
              placeholder="report@example.ru"
              autoComplete="off"
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Пароль / пароль приложения
            <input
              className={inputClass}
              type="password"
              value={mail.password}
              onChange={(event) =>
                setMail((current) => ({ ...current, password: event.target.value }))
              }
              placeholder={
                settings.mailPasswordFingerprint ? 'сохранён — введите, чтобы заменить' : 'не задан'
              }
              autoComplete="new-password"
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            От кого
            <input
              className={inputClass}
              type="email"
              value={mail.from}
              onChange={(event) => setMail((current) => ({ ...current, from: event.target.value }))}
              placeholder="report@example.ru"
            />
          </label>
          <div className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
            Получатели отчёта ({recipients.length})
            <div className="space-y-2 rounded-lg bg-slate-950/60 p-3">
              {recipients.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {recipients.map((address) => (
                    <span
                      key={address}
                      className="inline-flex items-center gap-2 rounded-full bg-slate-800 px-3 py-1 text-xs normal-case tracking-normal text-slate-200"
                    >
                      {address}
                      <button
                        type="button"
                        className="text-slate-400 transition hover:text-rose-300"
                        onClick={() => removeRecipient(address)}
                        aria-label={`Убрать ${address}`}
                        title="Убрать получателя"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs normal-case tracking-normal text-slate-500">
                  Получатели не заданы — отчёт отправлять некуда
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <input
                  className={`${inputClass} min-w-56 flex-1`}
                  value={recipientDraft}
                  onChange={(event) => setRecipientDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
                      event.preventDefault()
                      addRecipients()
                    }
                  }}
                  onBlur={addRecipients}
                  placeholder="owner@example.ru — Enter добавит адрес"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className={ghostButtonClass}
                  disabled={!recipientDraft.trim()}
                  onClick={addRecipients}
                >
                  Добавить
                </button>
              </div>
              <p className="text-[11px] normal-case tracking-normal text-slate-500">
                Можно вставить сразу список: адреса разделяются запятой, точкой с запятой или
                пробелом.
              </p>
            </div>
          </div>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Ежедневная отправка, время
            <input
              className={inputClass}
              type="time"
              value={mail.dailyTime}
              onChange={(event) =>
                setMail((current) => ({ ...current, dailyTime: event.target.value }))
              }
            />
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm text-slate-300">
            <input
              type="checkbox"
              className="h-5 w-5 accent-sky-600"
              checked={settings.mailAutoDaily}
              disabled={busy || mailBusy}
              onChange={(event) => void patch({ mailAutoDaily: event.target.checked })}
            />
            Отправлять отчёт каждый день
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={mailBusy}>
              Сохранить настройки почты
            </button>
            <button
              type="button"
              className={ghostButtonClass}
              disabled={mailBusy}
              onClick={() => void sendTestMail()}
            >
              {mailBusy ? 'Отправка…' : 'Отправить тестовый отчёт'}
            </button>
            {settings.mailPasswordFingerprint && (
              <button
                type="button"
                className={ghostButtonClass}
                disabled={mailBusy}
                onClick={() => void clearMailPassword()}
              >
                Удалить пароль
              </button>
            )}
          </div>
        </form>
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
