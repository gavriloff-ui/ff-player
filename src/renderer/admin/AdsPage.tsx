import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { AdAsset } from '@shared/types'
import { api, ApiError, mediaUrl } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  errorText,
  formatAdDuration,
  formatBytes,
  ghostButtonClass,
  inputClass
} from './ui'

export default function AdsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [assets, setAssets] = useState<AdAsset[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [durationSec, setDurationSec] = useState(10)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    try {
      setAssets(await api.ads())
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

  async function upload(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!file) {
      setError('Выберите файл')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await api.uploadAd(file, name.trim() || file.name, durationSec)
      setFile(null)
      setName('')
      setDurationSec(10)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(asset: AdAsset): Promise<void> {
    if (!window.confirm(`Удалить ролик «${asset.name}»?`)) {
      return
    }

    setBusy(true)
    try {
      await api.deleteAd(asset.id)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function playNow(asset: AdAsset): Promise<void> {
    setBusy(true)
    try {
      await api.playAdNow(asset.id)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function rename(asset: AdAsset): Promise<void> {
    const value = window.prompt('Новое название ролика', asset.name)
    if (value === null) {
      return
    }
    const next = value.trim()
    if (!next || next === asset.name) {
      return
    }

    setBusy(true)
    try {
      await api.renameAd(asset.id, next)
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-900 bg-rose-950/50 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Библиотека роликов</h2>

        {assets.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Пока нет материалов. Загрузите видео или изображение.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60"
              >
                <div className="aspect-video bg-black">
                  {asset.thumb && (
                    <img
                      src={mediaUrl(asset.thumb)}
                      alt={asset.name}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="space-y-2 p-3">
                  <p className="truncate font-medium">{asset.name}</p>
                  <p className="text-xs text-slate-500">
                    {asset.kind === 'image' ? 'Изображение' : 'Видео'} ·{' '}
                    {formatAdDuration(asset.durationMs)} · {formatBytes(asset.sizeBytes)}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => void playNow(asset)}
                    >
                      Показать
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => void rename(asset)}
                    >
                      Название
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={busy}
                      onClick={() => void remove(asset)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">Загрузить материал</h2>
        <p className="text-xs text-slate-500">
          Видео: MP4/MOV/WebM/MKV (несовместимые форматы будут перекодированы). Изображения:
          JPG/PNG/WebP — превращаются в ролик заданной длительности.
        </p>

        <form onSubmit={upload} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
            Файл
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,image/*"
              className={inputClass}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Название
            <input
              className={inputClass}
              placeholder="Например, Летняя акция"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Длительность для изображения, сек
            <input
              className={inputClass}
              type="number"
              min={1}
              max={3600}
              value={durationSec}
              onChange={(event) => setDurationSec(Number(event.target.value) || 10)}
            />
          </label>

          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={busy}>
              {busy ? 'Обработка файла…' : 'Загрузить'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
