import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Channel, ChannelImportResult } from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import { buttonClass, cardClass, errorText, ghostButtonClass, inputClass } from './ui'
import { useConfirm } from './ConfirmDialog'

export default function ChannelsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      setChannels(await api.channels())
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

  async function addChannel(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!name.trim() || !url.trim()) {
      return
    }

    setBusy(true)
    setNotice(null)
    try {
      await api.createChannel({ name: name.trim(), url: url.trim() })
      setName('')
      setUrl('')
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

  async function play(channel: Channel): Promise<void> {
    setBusy(true)
    try {
      await api.playerCommand({
        type: 'channel',
        channelId: channel.id,
        channelName: channel.name,
        channelUrl: channel.url
      })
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
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm uppercase tracking-wide text-slate-400">Каналы</h2>
            <p className="mt-1 text-xs text-slate-500">Поддерживаются списки M3U и M3U8</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">{channels.length} шт.</span>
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

        <ul className="divide-y divide-slate-800">
          {channels.length === 0 && (
            <li className="py-6 text-center text-sm text-slate-500">
              Пока нет каналов. Добавьте HLS-ссылку ниже или импортируйте M3U-файл.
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
                  onClick={() => void play(channel)}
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
    </div>
  )
}
