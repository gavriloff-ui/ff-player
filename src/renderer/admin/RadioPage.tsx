import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react'
import type { AppSettings, RadioStation } from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  errorText,
  ghostButtonClass,
  inputClass
} from './ui'
import { useConfirm } from './ConfirmDialog'

function StationLogo({ station }: { station: RadioStation }): ReactElement {
  const [failed, setFailed] = useState(false)

  if (station.logo && !failed) {
    return (
      <img
        src={station.logo}
        alt={station.name}
        loading="lazy"
        className="h-12 w-12 shrink-0 rounded-lg bg-slate-800 object-cover"
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-sm font-semibold uppercase text-slate-400">
      {station.name.slice(0, 2)}
    </div>
  )
}

export default function RadioPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [stations, setStations] = useState<RadioStation[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [logo, setLogo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [uploadingTrack, setUploadingTrack] = useState<{ name: string; percent: number } | null>(
    null
  )
  const trackInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const [stationData, settingsData] = await Promise.all([
        api.radioStations(),
        api.settings()
      ])
      setStations(stationData)
      setSettings(settingsData)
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

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) {
      return stations
    }
    return stations.filter(
      (station) =>
        station.name.toLowerCase().includes(needle) ||
        (station.genre ?? '').toLowerCase().includes(needle)
    )
  }, [query, stations])

  const currentStation = useMemo(
    () =>
      settings?.radioEnabled
        ? (stations.find((station) => station.url === settings.radioUrl) ?? null)
        : null,
    [settings, stations]
  )

  async function importFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    setImporting(true)
    setError(null)
    setNotice(null)
    try {
      const content = await file.text()
      const result = await api.importRadio(content)
      const details = [
        `добавлено: ${result.imported}`,
        result.skipped > 0 ? `уже были: ${result.skipped}` : '',
        result.invalid > 0 ? `пропущено: ${result.invalid}` : ''
      ].filter(Boolean)
      setNotice(`Импорт радио завершён — ${details.join(', ')}`)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setImporting(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  async function uploadTrack(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    setBusy(true)
    setError(null)
    setNotice(null)
    let uploaded = 0
    const failed: string[] = []

    try {
      for (const file of files) {
        setUploadingTrack({ name: file.name, percent: 0 })
        try {
          await api.uploadRadioTrack(file, (progress) =>
            setUploadingTrack({ name: file.name, percent: progress.percent })
          )
          uploaded += 1
        } catch (err) {
          failed.push(`${file.name} (${errorText(err)})`)
        }
      }
      await refresh()
      if (uploaded > 0) {
        setNotice(
          `Добавлено аудиофайлов: ${uploaded}. Они играют локально, интернет не нужен.`
        )
      }
      if (failed.length > 0) {
        setError(`Не добавлены: ${failed.join(', ')}`)
      }
    } catch (err) {
      setError(errorText(err))
    } finally {
      setUploadingTrack(null)
      setBusy(false)
    }
  }

  async function addStation(event: FormEvent): Promise<void> {
    event.preventDefault()
    const trimmedName = name.trim()
    const trimmedUrl = url.trim()
    const trimmedLogo = logo.trim()

    if (!trimmedName || !trimmedUrl) {
      setError('Укажите название и ссылку на поток')
      return
    }
    try {
      new URL(trimmedUrl)
    } catch {
      setError('Укажите корректный URL потока (http/https)')
      return
    }
    if (trimmedLogo) {
      try {
        new URL(trimmedLogo)
      } catch {
        setError('Укажите корректный URL логотипа или оставьте поле пустым')
        return
      }
    }

    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await api.createRadioStation({
        name: trimmedName,
        url: trimmedUrl,
        logo: trimmedLogo || null
      })
      setName('')
      setUrl('')
      setLogo('')
      setNotice(`Станция «${trimmedName}» добавлена`)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function toggle(station: RadioStation): Promise<void> {
    setBusy(true)
    try {
      await api.updateRadioStation(station.id, { enabled: !station.enabled })
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function play(station: RadioStation): Promise<void> {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      setSettings(await api.playRadioStation(station.id))
      setNotice(`В эфире: ${station.name}`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function stop(): Promise<void> {
    setBusy(true)
    try {
      setSettings(await api.stopRadio())
      setNotice('Радио выключено')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function move(station: RadioStation, delta: number): Promise<void> {
    const index = stations.findIndex((item) => item.id === station.id)
    const target = index + delta
    if (index < 0 || target < 0 || target >= stations.length) {
      return
    }

    const next = [...stations]
    ;[next[index], next[target]] = [next[target], next[index]]
    setStations(next)
    try {
      setStations(await api.reorderRadio(next.map((item) => item.id)))
    } catch (err) {
      setError(errorText(err))
      await refresh()
    }
  }

  async function remove(station: RadioStation): Promise<void> {
    if (
      !(await confirm({
        title: 'Удалить станцию?',
        message: `Станция «${station.name}» будет удалена из библиотеки.`,
        confirmLabel: 'Удалить'
      }))
    ) {
      return
    }

    setBusy(true)
    try {
      await api.deleteRadioStation(station.id)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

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
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Сейчас в эфире</h2>
        {currentStation ? (
          <div className="flex items-center gap-3">
            <StationLogo station={currentStation} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-white">
                {currentStation.name}
                {currentStation.url.startsWith('ffmedia://') && (
                  <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    локальный файл
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-slate-500">
                {currentStation.url.startsWith('ffmedia://')
                  ? 'играет из хранилища приложения'
                  : currentStation.url}
              </p>
            </div>
            <span className="flex items-center gap-1 rounded-full bg-emerald-950 px-2 py-1 text-xs text-emerald-300">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              играет
            </span>
            <button type="button" className={ghostButtonClass} disabled={busy} onClick={() => void stop()}>
              Стоп
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-500">
              {settings?.radioEnabled
                ? 'Радио включено, но станция не найдена в библиотеке.'
                : 'Радио выключено. Выберите станцию ниже, чтобы включить.'}
            </p>
            {settings?.radioEnabled && (
              <button type="button" className={ghostButtonClass} disabled={busy} onClick={() => void stop()}>
                Стоп
              </button>
            )}
          </div>
        )}
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm uppercase tracking-wide text-slate-400">Библиотека станций</h2>
            <p className="mt-1 text-xs text-slate-500">
              Формат M3U/M3U8: названия, жанры (<code>group-title</code>) и логотипы (
              <code>tvg-logo</code>) подхватываются автоматически.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">{stations.length} шт.</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
              className="hidden"
              onChange={(event) => void importFile(event)}
            />
            <button
              type="button"
              className={ghostButtonClass}
              disabled={importing || busy}
              onClick={() => fileInputRef.current?.click()}
            >
              {importing ? 'Импорт…' : 'Загрузить список'}
            </button>
          </div>
        </div>

        <input
          className={inputClass}
          placeholder="Поиск по названию или жанру"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />

        {filtered.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {stations.length === 0
              ? 'Пока нет станций. Загрузите M3U-список или добавьте станцию вручную.'
              : 'Ничего не найдено.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {filtered.map((station) => {
              const playing = currentStation?.id === station.id
              return (
                <li key={station.id} className="flex items-center gap-3 py-3">
                  <StationLogo station={station} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate font-medium">
                      <span className={station.enabled ? 'text-slate-100' : 'text-slate-500'}>
                        {station.name}
                      </span>
                      {station.genre && (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                          {station.genre}
                        </span>
                      )}
                      {playing && (
                        <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-[11px] text-emerald-300">
                          в эфире
                        </span>
                      )}
                      {!station.enabled && (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-500">
                          выкл
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-slate-500">{station.url}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={() => void play(station)}
                    >
                      Слушать
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => void toggle(station)}
                    >
                      {station.enabled ? 'Выключить' : 'Включить'}
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      aria-label="Переместить выше"
                      disabled={busy}
                      onClick={() => void move(station, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      aria-label="Переместить ниже"
                      disabled={busy}
                      onClick={() => void move(station, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={busy}
                      onClick={() => void remove(station)}
                    >
                      Удалить
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">
          Локальные аудиофайлы (без интернета)
        </h2>
        <p className="text-xs text-slate-500">
          Загрузите MP3 (а также M4A, AAC, OGG, FLAC, WAV) — файл копируется в хранилище
          приложения и играет без сети, даже если интернет-станция недоступна. Файл появится в
          библиотеке как станция с пометкой «Локальный файл».
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={trackInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.wav"
            multiple
            className="hidden"
            onChange={(event) => void uploadTrack(event)}
          />
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => trackInputRef.current?.click()}
          >
            Загрузить MP3
          </button>
          {uploadingTrack && (
            <span className="text-xs text-slate-400">
              {uploadingTrack.name} · {uploadingTrack.percent}%
            </span>
          )}
        </div>
        {uploadingTrack && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-sky-500 transition-all"
              style={{ width: `${uploadingTrack.percent}%` }}
            />
          </div>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Добавить станцию</h2>
        <form onSubmit={addStation} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Название
            <input
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Radio Record"
              disabled={busy}
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Ссылка на поток
            <input
              className={inputClass}
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://radio.example/stream.mp3"
              disabled={busy}
            />
          </label>
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
            Логотип (URL, необязательно)
            <input
              className={inputClass}
              type="url"
              value={logo}
              onChange={(event) => setLogo(event.target.value)}
              placeholder="https://radio.example/logo.png"
              disabled={busy}
            />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={busy}>
              Добавить
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}