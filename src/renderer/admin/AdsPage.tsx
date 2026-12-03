import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { AdAsset, CampaignWithRelations } from '@shared/types'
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
import { useConfirm } from './ConfirmDialog'

interface UploadState {
  index: number
  total: number
  fileName: string
  percent: number
  phase: 'upload' | 'processing'
}

export default function AdsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [assets, setAssets] = useState<AdAsset[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [durationSec, setDurationSec] = useState(10)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [uploadState, setUploadState] = useState<UploadState | null>(null)
  const [campaigns, setCampaigns] = useState<CampaignWithRelations[]>([])
  const [continuous, setContinuous] = useState(false)
  const [continuousCampaignId, setContinuousCampaignId] = useState('')
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const [assetData, campaignData, settings] = await Promise.all([
        api.ads(),
        api.campaigns().catch(() => [] as CampaignWithRelations[]),
        api.settings().catch(() => null)
      ])
      setAssets(assetData)
      setCampaigns(campaignData)
      if (settings) {
        setContinuous(settings.continuousAds)
        setContinuousCampaignId(settings.continuousAdsCampaignId ?? '')
      }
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
    if (files.length === 0) {
      setError('Выберите хотя бы один файл')
      return
    }

    setBusy(true)
    setError(null)
    setNotice(null)
    let uploaded = 0
    const failed: string[] = []
    try {
      for (const [index, file] of files.entries()) {
        setUploadState({
          index,
          total: files.length,
          fileName: file.name,
          percent: 0,
          phase: 'upload'
        })
        try {
          await api.uploadAd(file, file.name, durationSec, (progress) => {
            setUploadState({
              index,
              total: files.length,
              fileName: file.name,
              percent: progress.percent,
              phase: progress.percent >= 100 ? 'processing' : 'upload'
            })
          })
          uploaded += 1
        } catch (err) {
          failed.push(`${file.name} (${errorText(err)})`)
        }
      }
      setFiles([])
      setDurationSec(10)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      await refresh()
      if (uploaded > 0) {
        setNotice(
          failed.length > 0
            ? `Загружено: ${uploaded}. Не удалось обработать: ${failed.length}.`
            : `Все файлы загружены: ${uploaded}.`
        )
      }
      if (failed.length > 0) {
        setError(`Не загружены: ${failed.join(', ')}`)
      }
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
      setUploadState(null)
    }
  }

  function selectFiles(event: ChangeEvent<HTMLInputElement>): void {
    setFiles(Array.from(event.target.files ?? []))
    setError(null)
    setNotice(null)
  }

  async function remove(asset: AdAsset): Promise<void> {
    if (
      !(await confirm({
        title: 'Удалить ролик?',
        message: `Ролик «${asset.name}» будет удалён вместе со связанными кампаниями.`,
        confirmLabel: 'Удалить'
      }))
    ) {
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

  async function saveContinuous(next: {
    enabled?: boolean
    campaignId?: string
  }): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const patch = {
        continuousAds: next.enabled ?? continuous,
        continuousAdsCampaignId:
          next.campaignId !== undefined
            ? next.campaignId || null
            : continuousCampaignId || null
      }
      const updated = await api.updateSettings(patch)
      setContinuous(updated.continuousAds)
      setContinuousCampaignId(updated.continuousAdsCampaignId ?? '')
      setNotice(
        updated.continuousAds
          ? 'Реклама показывается постоянно: ролики идут подряд, без учёта расписания.'
          : 'Постоянный показ выключен: реклама выходит по расписанию кампаний.'
      )
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const overallPercent = uploadState
    ? Math.min(
        100,
        Math.round(((uploadState.index + uploadState.percent / 100) / uploadState.total) * 100)
      )
    : 0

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
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Постоянный показ</h2>
          <span
            className={`rounded-full px-3 py-1 text-xs ${
              continuous ? 'bg-amber-950 text-amber-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            {continuous ? 'ролики идут подряд' : 'по расписанию'}
          </span>
        </div>
        <label className="flex items-center justify-between gap-4 rounded-lg bg-slate-950/60 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Показывать рекламу постоянно</span>
            <span className="block text-xs text-slate-500">
              Ролики кампании крутятся один за другим, без учёта расписания, дней и лимитов.
              Остановить можно здесь или кнопкой «Стоп» на «Обзоре».
            </span>
          </span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-amber-500"
            checked={continuous}
            disabled={busy || campaigns.length === 0}
            onChange={(event) => void saveContinuous({ enabled: event.target.checked })}
          />
        </label>
        <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
          Кампания для постоянного показа
          <select
            className={inputClass}
            value={continuousCampaignId}
            disabled={busy}
            onChange={(event) => {
              setContinuousCampaignId(event.target.value)
              void saveContinuous({ campaignId: event.target.value })
            }}
          >
            <option value="">чередовать все включённые кампании</option>
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name}
                {campaign.enabled ? '' : ' (выключена)'}
              </option>
            ))}
          </select>
        </label>
        {campaigns.length === 0 && (
          <p className="text-xs text-amber-300">
            Сначала создайте кампанию с роликами на вкладке «Кампании».
          </p>
        )}
      </section>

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
          JPG/PNG/WebP — превращаются в ролик заданной длительности. Можно выбрать сразу
          несколько файлов; каждый обрабатывается по очереди.
        </p>

        <form onSubmit={upload} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
            Файл
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,image/*"
              multiple
              className={inputClass}
              onChange={selectFiles}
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

          <div className="self-end text-sm text-slate-400">
            {files.length > 0 ? `Выбрано файлов: ${files.length}` : 'Файлы не выбраны'}
          </div>

          {files.length > 0 && (
            <div className="max-h-28 overflow-y-auto rounded-lg bg-slate-950/60 p-3 text-xs text-slate-400 sm:col-span-2">
              {files.map((item) => (
                <p key={`${item.name}-${item.lastModified}`} className="truncate">
                  {item.name} · {formatBytes(item.size)}
                </p>
              ))}
            </div>
          )}

          {uploadState && (
            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="truncate">
                  {uploadState.phase === 'processing'
                    ? 'Обработка на сервере'
                    : 'Загрузка на сервер'}{' '}
                  · файл {uploadState.index + 1} из {uploadState.total}
                </span>
                <span className="ml-3 shrink-0 tabular-nums">{overallPercent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full bg-sky-500 transition-all duration-300 ${
                    uploadState.phase === 'processing' ? 'animate-pulse' : ''
                  }`}
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
              <p className="flex items-center justify-between gap-3 text-xs text-slate-500">
                <span className="truncate">{uploadState.fileName}</span>
                <span className="shrink-0 tabular-nums">
                  {uploadState.phase === 'processing' ? 'сервер…' : `${uploadState.percent}%`}
                </span>
              </p>
            </div>
          )}

          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={busy}>
              {busy ? 'Обработка…' : `Загрузить${files.length ? ` (${files.length})` : ''}`}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
