import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type {
  AdAsset,
  CampaignDraft,
  CampaignWithRelations,
  Schedule
} from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  daysLabel,
  daysToMask,
  errorText,
  ghostButtonClass,
  inputClass,
  maskToDays,
  scheduleSummary,
  WEEK_DAYS
} from './ui'
import { useConfirm } from './ConfirmDialog'

export default function CampaignsPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [campaigns, setCampaigns] = useState<CampaignWithRelations[]>([])
  const [assets, setAssets] = useState<AdAsset[]>([])
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [name, setName] = useState('')
  const [assetId, setAssetId] = useState('')
  const [items, setItems] = useState<Array<{ assetId: string; repeats: number }>>([])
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
      items,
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
    setItems(campaign.items.map((item) => ({ assetId: item.assetId, repeats: item.repeats })))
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
    setItems((current) => [...current, { assetId, repeats: 1 }])
    setAssetId('')
  }

  function moveItem(index: number, direction: -1 | 1): void {
    setItems((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      const item = next[index]
      next[index] = next[target] as { assetId: string; repeats: number }
      next[target] = item as { assetId: string; repeats: number }
      return next
    })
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
            <p className="text-xs uppercase tracking-wide text-slate-400">Порядок роликов в блоке</p>
            {items.length === 0 ? (
              <p className="text-slate-500">Добавьте один или несколько роликов. Они будут показаны по порядку.</p>
            ) : items.map((item, index) => {
              const asset = assets.find((value) => value.id === item.assetId)
              return (
                <div key={`${item.assetId}-${index}`} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-900 p-2">
                  <span className="w-5 text-slate-500">{index + 1}</span>
                  <span className="min-w-32 flex-1 truncate">{asset?.name ?? 'Удалённый ролик'}</span>
                  <label className="flex items-center gap-2 text-xs text-slate-400">Повторов
                    <input className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100" type="number" min={1} max={20} value={item.repeats} onChange={(event) => setItems((current) => current.map((value, itemIndex) => itemIndex === index ? { ...value, repeats: Math.max(1, Math.min(20, Number(event.target.value) || 1)) } : value))} />
                  </label>
                  <button type="button" className={ghostButtonClass} disabled={index === 0 || busy} onClick={() => moveItem(index, -1)}>↑</button>
                  <button type="button" className={ghostButtonClass} disabled={index === items.length - 1 || busy} onClick={() => moveItem(index, 1)}>↓</button>
                  <button type="button" className={dangerButtonClass} disabled={busy} onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Убрать</button>
                </div>
              )
            })}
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
    </div>
  )
}
