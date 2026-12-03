import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactElement
} from 'react'
import type {
  Channel,
  ChannelCheckResult,
  ChannelImportResult,
  PlayerState
} from '@shared/types'
import type { ChannelCheckMap, StoredChannelCheck } from '@shared/channelChecks'
import { mergeChannelChecks } from '@shared/channelChecks'
import { api, ApiError } from '@renderer/lib/api'
import { buttonClass, cardClass, errorText, ghostButtonClass, inputClass } from './ui'
import { useConfirm } from './ConfirmDialog'

function initials(name: string): string {
  const words = name.trim().split(/\s+/).slice(0, 2)
  const value = words.map((word) => word[0] ?? '').join('')
  return value.toUpperCase() || '?'
}

function ChannelLogo({
  name,
  logo,
  large = false
}: {
  name: string
  logo: string | null
  large?: boolean
}): ReactElement {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [logo])

  const sizeClass = large ? 'h-14 w-14 text-base' : 'h-12 w-12 text-sm'

  if (logo && !failed) {
    return (
      <img
        src={logo}
        alt={name}
        loading="lazy"
        className={`${sizeClass} shrink-0 rounded-lg bg-slate-800 object-contain p-1`}
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-lg bg-slate-800 font-semibold uppercase text-slate-400`}
    >
      {initials(name)}
    </div>
  )
}

function formatLatency(latencyMs: number | null): string {
  if (latencyMs === null) return ''
  return latencyMs < 1000 ? `${latencyMs} мс` : `${(latencyMs / 1000).toFixed(1)} с`
}

function formatCheckedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function checkTitle(check: ChannelCheckResult): string {
  const time = formatCheckedAt(check.checkedAt)
  if (check.online) {
    return `Доступен, HTTP ${check.status ?? 200}, ${formatLatency(check.latencyMs)}, проверен в ${time}`
  }
  const reason =
    check.error === 'timeout'
      ? 'таймаут'
      : check.error === 'network'
        ? 'сетевая ошибка'
        : check.status
          ? `HTTP ${check.status}`
          : 'нет ответа'
  return `Недоступен: ${reason}, проверен в ${time}`
}

export default function ChannelsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [player, setPlayer] = useState<PlayerState | null>(null)
  const [checks, setChecks] = useState<ChannelCheckMap>({})
  const [checkingAll, setCheckingAll] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [logo, setLogo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const [channelData, playerData] = await Promise.all([api.channels(), api.playerState()])
      setChannels(channelData)
      setPlayer(playerData)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorText(err))
    }
  }, [onUnauthorized])

  // Results are kept by the main process and mirrored into the player state,
  // so they survive switching tabs and are shared with other open panels.
  const refreshPlayer = useCallback(async () => {
    try {
      const [playerData, stored] = await Promise.all([
        api.playerState(),
        api.channelChecks().catch(() => ({}) as Record<string, ChannelCheckResult>)
      ])
      setPlayer(playerData)
      const entries: ChannelCheckMap = {}
      for (const [id, result] of Object.entries(stored)) {
        entries[id] = { result, pendingSince: null }
      }
      setChecks((current) => mergeChannelChecks(current, entries))
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
      }
    }
  }, [onUnauthorized])

  useEffect(() => {
    void refresh()
    void refreshPlayer()
    const timer = setInterval(() => void refreshPlayer(), 5000)
    return () => clearInterval(timer)
  }, [refresh, refreshPlayer])

  async function addChannel(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!name.trim() || !url.trim()) {
      return
    }

    setBusy(true)
    setNotice(null)
    try {
      await api.createChannel({
        name: name.trim(),
        url: url.trim(),
        logo: logo.trim() || null
      })
      setName('')
      setUrl('')
      setLogo('')
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (file.size > 5 * 1024 * 1024) {
      setError('Файл списка не должен быть больше 5 МБ')
      return
    }

    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result: ChannelImportResult = await api.importChannels(await file.text())
      await refresh()
      const details = [
        `добавлено: ${result.imported}`,
        result.skipped > 0 ? `уже были: ${result.skipped}` : '',
        result.invalid > 0 ? `пропущено: ${result.invalid}` : ''
      ].filter(Boolean)
      setNotice(`Импорт завершён — ${details.join(', ')}`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function removeChannel(channel: Channel): Promise<void> {
    if (
      !(await confirm({
        title: 'Удалить канал?',
        message: `Канал «${channel.name}» будет удалён из списка.`,
        confirmLabel: 'Удалить'
      }))
    ) {
      return
    }

    setBusy(true)
    try {
      await api.deleteChannel(channel.id)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function toggleEnabled(channel: Channel): Promise<void> {
    setBusy(true)
    try {
      await api.updateChannel(channel.id, { enabled: !channel.enabled })
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function play(channel: Channel): Promise<void> {
    setBusy(true)
    try {
      await api.playerCommand({
        type: 'channel',
        channelId: channel.id,
        channelName: channel.name,
        channelUrl: channel.url,
        channelLogo: channel.logo
      })
      await refreshPlayer()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  function markPending(channelId: string): void {
    setChecks((current) => ({
      ...current,
      [channelId]: {
        result: current[channelId]?.result ?? null,
        pendingSince: new Date().toISOString()
      }
    }))
  }

  function clearPending(channelId: string, result: ChannelCheckResult): void {
    setChecks((current) => ({ ...current, [channelId]: { result, pendingSince: null } }))
  }

  async function checkChannel(channel: Channel): Promise<void> {
    markPending(channel.id)
    try {
      const result = await api.checkChannel(channel.id)
      clearPending(channel.id, result)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(errorText(err))
      setChecks((current) => ({
        ...current,
        [channel.id]: { result: current[channel.id]?.result ?? null, pendingSince: null }
      }))
    }
  }

  async function checkAll(): Promise<void> {
    if (checkingAll || channels.length === 0) return
    setCheckingAll(true)
    try {
      for (const channel of channels) {
        await checkChannel(channel)
      }
    } finally {
      setCheckingAll(false)
    }
  }

  const activeChannel = channels.find((channel) => channel.id === player?.channelId) ?? null
  const activeName = player?.channelName ?? activeChannel?.name ?? ''
  const activeLogo = player?.channelLogo ?? activeChannel?.logo ?? null
  const onAir = Boolean(player?.channelId && player.playing)

  return (
    <div className="space-y-6">
      {dialog}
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Сейчас в эфире</h2>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs ${
              onAir ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${onAir ? 'bg-emerald-400' : 'bg-slate-500'}`}
            />
            {onAir ? 'В эфире' : player?.channelId ? 'Остановлен' : 'Канал не выбран'}
          </span>
        </div>

        {player?.channelId ? (
          <div className="flex items-center gap-3 rounded-xl bg-slate-950/60 p-3">
            <ChannelLogo name={activeName} logo={activeLogo} large />
            <div className="min-w-0">
              <p className="truncate font-medium">{activeName || 'Канал'}</p>
              <p className="truncate text-xs text-slate-500">{player.channelUrl}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            Выберите канал кнопкой «В эфир» — он появится здесь и на экране плеера.
          </p>
        )}
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm uppercase tracking-wide text-slate-400">Каналы</h2>
            <p className="mt-1 text-xs text-slate-500">Поддерживаются списки M3U и M3U8</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-500">{channels.length} шт.</span>
            <button
              type="button"
              className={ghostButtonClass}
              disabled={busy || checkingAll || channels.length === 0}
              onClick={() => void checkAll()}
            >
              {checkingAll ? 'Проверка…' : 'Проверить все'}
            </button>
            <input
              ref={importInput}
              type="file"
              accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
              className="hidden"
              onChange={(event) => void importFile(event)}
            />
            <button
              type="button"
              className={ghostButtonClass}
              disabled={busy}
              onClick={() => importInput.current?.click()}
            >
              Импорт файла
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          <span className="font-medium text-slate-300">В эфир</span> — включить канал на экране
          сейчас. <span className="font-medium text-slate-300">Восстанавливать</span> — разрешить
          автоматически включать этот канал после перезапуска приложения (см. «Возвращаться к
          последнему каналу» в настройках). Кнопка «Проверить» только опрашивает поток и эфир не
          меняет.
        </p>

        <ul className="space-y-2">
          {channels.length === 0 && (
            <li className="py-6 text-center text-sm text-slate-500">
              Пока нет каналов. Добавьте HLS-ссылку ниже или импортируйте M3U-файл.
            </li>
          )}
          {channels.map((channel) => {
            const storedCheck: StoredChannelCheck | undefined = checks[channel.id]
            const check = storedCheck?.result ?? null
            const isChecking = Boolean(storedCheck?.pendingSince)
            const isActive = onAir && player?.channelId === channel.id

            return (
              <li
                key={channel.id}
                className={`rounded-xl border p-3 transition ${
                  isActive
                    ? 'border-emerald-700 bg-emerald-950/20'
                    : 'border-slate-800 bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <ChannelLogo name={channel.name} logo={channel.logo} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-medium">{channel.name}</p>
                      {isActive && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-950 px-2 py-0.5 text-xs text-emerald-300">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                          В эфире
                        </span>
                      )}
                      {!channel.enabled && (
                        <span
                          className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400"
                          title="Канал выключен: он не используется для автовосстановления эфира после перезапуска"
                        >
                          скрыт из автозапуска
                        </span>
                      )}
                      {isChecking ? (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400">
                          проверка…
                        </span>
                      ) : check ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${
                            check.online
                              ? 'bg-emerald-950 text-emerald-300'
                              : 'bg-rose-950 text-rose-300'
                          }`}
                          title={checkTitle(check)}
                        >
                          {check.online
                            ? `доступен${check.latencyMs !== null ? ` · ${formatLatency(check.latencyMs)}` : ''}`
                            : 'недоступен'}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-500">
                          не проверялся
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500">{channel.url}</p>
                    {check && !isChecking && (
                      <p className="text-xs text-slate-400">
                        Проверен {formatCheckedAt(check.checkedAt)}
                        {check.online && check.status ? ` · HTTP ${check.status}` : ''}
                        {check.online && check.latencyMs !== null
                          ? ` · ${formatLatency(check.latencyMs)}`
                          : ''}
                        {!check.online && check.error === 'timeout' ? ' · таймаут' : ''}
                        {!check.online && check.error === 'network' ? ' · сетевая ошибка' : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy || isChecking}
                      onClick={() => void checkChannel(channel)}
                    >
                      Проверить
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => void toggleEnabled(channel)}
                      title={
                        channel.enabled
                          ? 'Убрать канал из списка для автовосстановления после перезапуска. Эфир не прерывается.'
                          : 'Разрешить автовосстановление канала после перезапуска приложения'
                      }
                    >
                      {channel.enabled ? 'Не восстанавливать' : 'Восстанавливать'}
                    </button>
                    <button
                      type="button"
                      className={isActive ? ghostButtonClass : buttonClass}
                      disabled={busy}
                      onClick={() => void play(channel)}
                      title={
                        isActive
                          ? 'Перезапустить поток на экране'
                          : 'Показать этот канал на экране прямо сейчас'
                      }
                    >
                      {isActive ? 'Перезапустить' : 'В эфир'}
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
                </div>
              </li>
            )
          })}
        </ul>

        <form onSubmit={addChannel} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_1.5fr_auto]">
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
          <input
            className={inputClass}
            placeholder="URL логотипа (необязательно)"
            type="url"
            value={logo}
            onChange={(event) => setLogo(event.target.value)}
          />
          <button type="submit" className={buttonClass} disabled={busy}>
            Добавить
          </button>
        </form>
      </section>
    </div>
  )
}