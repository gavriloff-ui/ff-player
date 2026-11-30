import {
  useCallback,
  useEffect,
  useState,
  type DragEvent,
  type FormEvent
} from 'react'
import type {
  AdAsset,
  CampaignDraft,
  CampaignWithRelations,
  Schedule
} from '@shared/types'
import { api, ApiError, mediaUrl } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  daysLabel,
  daysToMask,
  errorText,
  formatAdDuration,
  ghostButtonClass,
  inputClass,
  maskToDays,
  scheduleSummary,
  WEEK_DAYS
} from './ui'
import { useConfirm } from './ConfirmDialog'

interface DraftItem {
  uid: string
  assetId: string
  repeats: number
}

function createDraftItem(assetId: string): DraftItem {
  const uid =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${assetId}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  return { uid, assetId, repeats: 1 }
}

function reorder<T>(values: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= values.length || to >= values.length) {
    return values
  }
  const next = [...values]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved as T)
  return next
}

export default function CampaignsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [campaigns, setCampaigns] = useState<CampaignWithRelations[]>([])
  const [assets, setAssets] = useState<AdAsset[]>([])
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [name, setName] = useState('')
  const [assetId, setAssetId] = useState('')
  const [items, setItems] = useState<DraftItem[]>([])
  const [scheduleId, setScheduleId] = useState('')
  const [priority, setPriority] = useState(0)
  const [weight, setWeight] = useState(1)
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0])
  const [timeFrom, setTimeFrom] = useState('')
  const [timeTo, setTimeTo] = useState('')
  const [maxPerDay, setMaxPerDay] = useState('')
  const [minGapMin, setMinGapMin] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [previewAsset, setPreviewAsset] = useState<AdAsset | null>(null)
  const [draggedUid, setDraggedUid] = useState<string | null>(null)
  const [dragOverUid, setDragOverUid] = useState<string | null>(null)

  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      const [campaignData, assetData, scheduleData] = await Promise.all([
        api.campaigns(),
        api.ads(),
        api.schedules()
      ])
      setCampaigns(campaignData)
      setAssets(assetData)
      setSchedules(
        scheduleData.filter(
          (schedule) =>
            schedule.kind === 'ad_interval' ||
            schedule.kind === 'ad_cron' ||
            schedule.kind === 'ad_manual'
        )
      )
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
    if (!previewAsset) return
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setPreviewAsset(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previewAsset])

  async function createCampaign(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!name.trim() || items.length === 0) {
      setError('Укажите название и добавьте хотя бы один ролик в блок')
      return
    }
    if ((timeFrom && !timeTo) || (!timeFrom && timeTo)) {
      setError('Заполните оба поля времени или оставьте их пустыми')
      return
    }
    if (days.length === 0) {
      setError('Выберите хотя бы один день показа')
      return
    }

    const draft: CampaignDraft = {
      name: name.trim(),
      assetId: items[0]?.assetId ?? '',
      items: items.map((item) => ({ assetId: item.assetId, repeats: item.repeats })),
      scheduleId: scheduleId || null,
      enabled,
      priority,
      weight,
      startsAt: null,
      endsAt: null,
      daysMask: daysToMask(days),
      timeFrom: timeFrom || null,
      timeTo: timeTo || null,
      maxPerDay: maxPerDay ? Number(maxPerDay) : null,
      minGapMin: minGapMin ? Number(minGapMin) : null
    }

    setBusy(true)
    try {
      if (editingId) {
        await api.updateCampaign(editingId, draft)
      } else {
        await api.createCampaign(draft)
      }
      resetForm()
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  function resetForm(): void {
    setEditingId(null)
    setName('')
    setAssetId('')
    setItems([])
    setScheduleId('')
    setPriority(0)
    setWeight(1)
    setDays([1, 2, 3, 4, 5, 6, 0])
    setTimeFrom('')
    setTimeTo('')
    setMaxPerDay('')
    setMinGapMin('')
    setEnabled(true)
  }

  function startEdit(campaign: CampaignWithRelations): void {
    setEditingId(campaign.id)
    setName(campaign.name)
    setAssetId('')
    setItems(
      campaign.items.map((item) => {
        const draftItem = createDraftItem(item.assetId)
        return { ...draftItem, repeats: item.repeats }
      })
    )
    setScheduleId(campaign.scheduleId ?? '')
    setPriority(campaign.priority)
    setWeight(campaign.weight)
    setDays(maskToDays(campaign.daysMask))
    setTimeFrom(campaign.timeFrom ?? '')
    setTimeTo(campaign.timeTo ?? '')
    setMaxPerDay(campaign.maxPerDay ? String(campaign.maxPerDay) : '')
    setMinGapMin(campaign.minGapMin !== null ? String(campaign.minGapMin) : '')
    setEnabled(campaign.enabled)
    setError(null)
  }

  async function toggle(campaign: CampaignWithRelations): Promise<void> {
    setBusy(true)
    try {
      await api.updateCampaign(campaign.id, { enabled: !campaign.enabled })
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(campaign: CampaignWithRelations): Promise<void> {
    if (
      !(await confirm({
        title: 'Удалить кампанию?',
        message: `Кампания «${campaign.name}» будет удалена.`,
        confirmLabel: 'Удалить'
      }))
    ) {
      return
    }

    setBusy(true)
    try {
      await api.deleteCampaign(campaign.id)
      if (editingId === campaign.id) {
        resetForm()
      }
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  function toggleDay(day: number): void {
    setDays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day]
    )
  }

  function addItem(): void {
    if (!assetId || items.length >= 100) return
    setItems((current) => [...current, createDraftItem(assetId)])
    setAssetId('')
  }

  function removeItem(uid: string): void {
    setItems((current) => current.filter((item) => item.uid !== uid))
  }

  function setItemRepeats(uid: string, repeats: number): void {
    setItems((current) =>
      current.map((item) =>
        item.uid === uid
          ? { ...item, repeats: Math.max(1, Math.min(20, repeats || 1)) }
          : item
      )
    )
  }

  function moveItem(index: number, direction: -1 | 1): void {
    setItems((current) => reorder(current, index, index + direction))
  }

  function dragStart(event: DragEvent<HTMLDivElement>, uid: string): void {
    const target = event.target as HTMLElement
    if (target.closest('input, button, select, textarea, a')) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', uid)
    setDraggedUid(uid)
  }

  function dragOver(event: DragEvent<HTMLDivElement>, uid: string): void {
    if (!draggedUid || draggedUid === uid) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDragOverUid(uid)
  }

  function drop(event: DragEvent<HTMLDivElement>, uid: string): void {
    event.preventDefault()
    const sourceUid = draggedUid ?? event.dataTransfer.getData('text/plain')
    setDraggedUid(null)
    setDragOverUid(null)
    if (!sourceUid || sourceUid === uid) return
    setItems((current) =>
      reorder(
        current,
        current.findIndex((item) => item.uid === sourceUid),
        current.findIndex((item) => item.uid === uid)
      )
    )
  }

  function dragEnd(): void {
    setDraggedUid(null)
    setDragOverUid(null)
  }

  return (
    <div className="space-y-6">
      {dialog}
      {error && (
        <div className="rounded-xl border border-rose-900 bg-rose-950/50 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <section className={cardClass}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Кампании</h2>
          <span className="text-xs text-slate-500">{campaigns.length} шт.</span>
        </div>

        {campaigns.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Кампаний пока нет. Создайте первую ниже.
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {campaign.name}
                      <span
                        className={`ml-2 rounded px-2 py-0.5 text-xs ${
                          campaign.enabled
                            ? 'bg-emerald-950 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {campaign.enabled ? 'вкл' : 'выкл'}
                      </span>
                    </p>
                    {campaign.items.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {campaign.items.map((item) => (
                          <button
                            key={`${campaign.id}-${item.assetId}-${item.sortOrder}`}
                            type="button"
                            onClick={() => setPreviewAsset(item.asset)}
                            className="group relative h-9 w-14 overflow-hidden rounded border border-slate-800 bg-black"
                            title={`${item.asset.name}${item.repeats > 1 ? ` ×${item.repeats}` : ''} — предпросмотр`}
                            aria-label={`Предпросмотр: ${item.asset.name}`}
                          >
                            {item.asset.thumb ? (
                              <img
                                src={mediaUrl(item.asset.thumb)}
                                alt=""
                                draggable={false}
                                className="h-full w-full object-cover transition group-hover:opacity-80"
                              />
                            ) : (
                              <span className="flex h-full w-full items-center justify-center text-[10px] text-slate-600">
                                —
                              </span>
                            )}
                            {item.repeats > 1 && (
                              <span className="absolute bottom-0 right-0 bg-black/75 px-1 text-[10px] text-slate-200">
                                ×{item.repeats}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-slate-500">
                      {campaign.items.map((item) => `${item.asset.name}${item.repeats > 1 ? ` ×${item.repeats}` : ''}`).join(' → ')} · {scheduleSummary(campaign.schedule)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => startEdit(campaign)}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={busy}
                      onClick={() => void toggle(campaign)}
                    >
                      {campaign.enabled ? 'Выключить' : 'Включить'}
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={busy}
                      onClick={() => void remove(campaign)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-400">
                  {daysLabel(campaign.daysMask)}
                  {campaign.timeFrom && campaign.timeTo
                    ? ` · ${campaign.timeFrom}–${campaign.timeTo}`
                    : ''}
                  {` · приоритет ${campaign.priority} · вес ${campaign.weight}`}
                  {campaign.maxPerDay ? ` · до ${campaign.maxPerDay} показов/день` : ''}
                  {campaign.minGapMin ? ` · пауза ${campaign.minGapMin} мин` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">
          {editingId ? 'Редактирование кампании' : 'Новая кампания'}
        </h2>

        {assets.length === 0 && (
          <p className="rounded-lg border border-amber-900 bg-amber-950/40 px-3 py-2 text-sm text-amber-300">
            Сначала загрузите хотя бы один ролик во вкладке «Реклама».
          </p>
        )}

        <form onSubmit={createCampaign} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Название
            <input
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например, Вечерний блок"
              required
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Добавить ролик в блок
            <select
              className={inputClass}
              value={assetId}
              onChange={(event) => setAssetId(event.target.value)}
            >
              <option value="">— выберите —</option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <button type="button" className={ghostButtonClass} disabled={!assetId || busy} onClick={addItem}>
              Добавить в блок
            </button>
          </div>

          <div className="space-y-2 rounded-lg bg-slate-950/60 p-3 text-sm sm:col-span-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs uppercase tracking-wide text-slate-400">Порядок роликов в блоке</p>
              <p className="text-[11px] text-slate-500">Перетащите карточку мышью, чтобы изменить порядок</p>
            </div>
            {items.length === 0 ? (
              <p className="text-slate-500">Добавьте один или несколько роликов. Они будут показаны по порядку.</p>
            ) : (
              items.map((item, index) => {
                const asset = assets.find((value) => value.id === item.assetId)
                const isDragging = draggedUid === item.uid
                const isDropTarget =
                  Boolean(draggedUid) && dragOverUid === item.uid && draggedUid !== item.uid
                return (
                  <div
                    key={item.uid}
                    draggable
                    onDragStart={(event) => dragStart(event, item.uid)}
                    onDragOver={(event) => dragOver(event, item.uid)}
                    onDrop={(event) => drop(event, item.uid)}
                    onDragEnd={dragEnd}
                    className={`flex flex-wrap items-center gap-3 rounded-lg border bg-slate-900 p-2 transition ${
                      isDragging ? 'border-sky-500/40 opacity-40' : 'border-transparent'
                    } ${isDropTarget ? 'border-sky-500 ring-1 ring-sky-500' : ''}`}
                  >
                    <span
                      className="flex w-4 shrink-0 cursor-grab select-none items-center justify-center text-slate-500 active:cursor-grabbing"
                      title="Перетащите, чтобы изменить порядок"
                      aria-hidden="true"
                    >
                      ⠿
                    </span>
                    <span className="w-4 shrink-0 text-center text-xs tabular-nums text-slate-500">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      className="group relative h-14 w-24 shrink-0 overflow-hidden rounded-md bg-black"
                      onClick={() => asset && setPreviewAsset(asset)}
                      disabled={!asset}
                      title={asset ? 'Открыть предпросмотр' : 'Ролик удалён'}
                      aria-label={asset ? `Предпросмотр: ${asset.name}` : 'Ролик удалён'}
                    >
                      {asset?.thumb ? (
                        <img
                          src={mediaUrl(asset.thumb)}
                          alt=""
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[10px] uppercase text-slate-600">
                          нет превью
                        </span>
                      )}
                      {asset && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-lg text-white opacity-0 transition group-hover:opacity-100">
                          ▶
                        </span>
                      )}
                      {asset && (
                        <span className="absolute bottom-0 right-0 rounded-tl bg-black/75 px-1 text-[10px] tabular-nums text-slate-200">
                          {formatAdDuration(asset.durationMs)}
                        </span>
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{asset?.name ?? 'Удалённый ролик'}</p>
                      <p className="text-xs text-slate-500">
                        {asset
                          ? `${asset.kind === 'image' ? 'Изображение' : 'Видео'}${
                              asset.width && asset.height
                                ? ` · ${asset.width}×${asset.height}`
                                : ''
                            } · ${formatAdDuration(asset.durationMs)}`
                          : 'Файл недоступен'}
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-400">
                      Повторов
                      <input
                        className="w-14 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                        type="number"
                        min={1}
                        max={20}
                        value={item.repeats}
                        onChange={(event) => setItemRepeats(item.uid, Number(event.target.value))}
                      />
                    </label>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={index === 0 || busy}
                      onClick={() => moveItem(index, -1)}
                      aria-label="Переместить выше"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClass}
                      disabled={index === items.length - 1 || busy}
                      onClick={() => moveItem(index, 1)}
                      aria-label="Переместить ниже"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={dangerButtonClass}
                      disabled={busy}
                      onClick={() => removeItem(item.uid)}
                    >
                      Убрать
                    </button>
                  </div>
                )
              })
            )}
          </div>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Расписание
            <select
              className={inputClass}
              value={scheduleId}
              onChange={(event) => setScheduleId(event.target.value)}
            >
              <option value="">только вручную</option>
              {schedules.map((schedule) => (
                <option key={schedule.id} value={schedule.id}>
                  {schedule.name} — {scheduleSummary(schedule)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Приоритет (0–100)
            <input
              className={inputClass}
              type="number"
              min={0}
              max={100}
              value={priority}
              onChange={(event) => setPriority(Number(event.target.value) || 0)}
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Вес ротации (1–100)
            <input
              className={inputClass}
              type="number"
              min={1}
              max={100}
              value={weight}
              onChange={(event) => setWeight(Number(event.target.value) || 1)}
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Лимит показов в день
            <input
              className={inputClass}
              type="number"
              min={1}
              placeholder="без лимита"
              value={maxPerDay}
              onChange={(event) => setMaxPerDay(event.target.value)}
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Минимальная пауза, мин
            <input
              className={inputClass}
              type="number"
              min={0}
              placeholder="без паузы"
              value={minGapMin}
              onChange={(event) => setMinGapMin(event.target.value)}
            />
          </label>

          <div className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Дни показа
            <div className="flex flex-wrap gap-1 pt-1">
              {WEEK_DAYS.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleDay(day.value)}
                  className={`rounded-lg px-3 py-1 text-sm ${
                    days.includes(day.value)
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
              Время с
              <input
                className={inputClass}
                type="time"
                value={timeFrom}
                onChange={(event) => setTimeFrom(event.target.value)}
              />
            </label>
            <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
              Время по
              <input
                className={inputClass}
                type="time"
                value={timeTo}
                onChange={(event) => setTimeTo(event.target.value)}
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            Кампания включена
          </label>

          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={busy || assets.length === 0}>
              {editingId ? 'Сохранить' : 'Создать кампанию'}
            </button>
            {editingId && (
              <button type="button" className={ghostButtonClass} onClick={resetForm}>
                Отмена
              </button>
            )}
          </div>
        </form>
      </section>

      {previewAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Просмотр ролика: ${previewAsset.name}`}
          onClick={() => setPreviewAsset(null)}
        >
          <div
            className="w-full max-w-4xl space-y-2"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 text-sm text-slate-200">
              <p className="truncate font-medium">{previewAsset.name}</p>
              <button
                type="button"
                className={ghostButtonClass}
                onClick={() => setPreviewAsset(null)}
              >
                Закрыть
              </button>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-700 bg-black">
              <video
                key={previewAsset.id}
                src={mediaUrl(previewAsset.playFile)}
                poster={previewAsset.thumb ? mediaUrl(previewAsset.thumb) : undefined}
                controls
                autoPlay
                muted
                loop
                playsInline
                className="max-h-[70vh] w-full"
              />
            </div>
            <p className="text-xs text-slate-400">
              {previewAsset.kind === 'image' ? 'Изображение' : 'Видео'} ·{' '}
              {formatAdDuration(previewAsset.durationMs)}
              {previewAsset.width && previewAsset.height
                ? ` · ${previewAsset.width}×${previewAsset.height}`
                : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
