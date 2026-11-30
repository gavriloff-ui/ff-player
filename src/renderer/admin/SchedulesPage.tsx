import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { Schedule, ScheduleDraft, ScheduleKind } from '@shared/types'
import { api, ApiError } from '@renderer/lib/api'
import {
  buttonClass,
  cardClass,
  dangerButtonClass,
  errorText,
  ghostButtonClass,
  inputClass,
  scheduleSummary,
  WEEK_DAYS
} from './ui'
import { useConfirm } from './ConfirmDialog'

const KIND_LABELS: Record<string, string> = {
  ad_interval: 'Каждые N минут',
  ad_cron: 'В заданное время',
  ad_manual: 'Только вручную',
  screen_on: 'Включение экрана',
  screen_off: 'Выключение экрана'
}

export default function SchedulesPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ScheduleKind>('ad_interval')
  const [everyMinutes, setEveryMinutes] = useState(30)
  const [anchor, setAnchor] = useState<'playback' | 'clock'>('playback')
  const [times, setTimes] = useState('09:00, 12:00, 15:00, 18:00')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingEnabled, setEditingEnabled] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const { confirm, dialog } = useConfirm()

  const refresh = useCallback(async () => {
    try {
      setSchedules(await api.schedules())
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

  async function createSchedule(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!name.trim()) {
      setError('Укажите название расписания')
      return
    }

    let config: ScheduleDraft['config'] = {}

    if (kind === 'ad_interval') {
      if (!Number.isFinite(everyMinutes) || everyMinutes < 1) {
        setError('Интервал должен быть не меньше 1 минуты')
        return
      }
      config = { everyMinutes: Math.round(everyMinutes), anchor }
    } else if (kind === 'ad_cron' || kind === 'screen_on' || kind === 'screen_off') {
      const parsedTimes = times
        .split(/[,;\s]+/)
        .map((value) => value.trim())
        .filter(Boolean)
      if (parsedTimes.length === 0) {
        setError('Добавьте хотя бы одно время показа')
        return
      }
      const invalid = parsedTimes.find((value) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
      if (invalid) {
        setError(`Неверный формат времени: ${invalid}. Используйте ЧЧ:ММ`)
        return
      }
      if (days.length === 0) {
        setError('Выберите хотя бы один день недели')
        return
      }
      config = { times: parsedTimes, days }
    }

    const draft: ScheduleDraft = {
      name: name.trim(),
      kind,
      config,
      enabled: editingId ? editingEnabled : true
    }

    setBusy(true)
    try {
      if (editingId) {
        await api.updateSchedule(editingId, draft)
      } else {
        await api.createSchedule(draft)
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
    setEditingEnabled(true)
    setName('')
    setKind('ad_interval')
    setEveryMinutes(30)
    setAnchor('playback')
    setTimes('09:00, 12:00, 15:00, 18:00')
    setDays([1, 2, 3, 4, 5, 6, 0])
  }

  function startEdit(schedule: Schedule): void {
    setEditingId(schedule.id)
    setEditingEnabled(schedule.enabled)
    setName(schedule.name)
    setKind(schedule.kind)

    if (schedule.kind === 'ad_interval') {
      const config = schedule.config as { everyMinutes?: number; anchor?: 'playback' | 'clock' }
      setEveryMinutes(config.everyMinutes ?? 30)
      setAnchor(config.anchor === 'clock' ? 'clock' : 'playback')
    } else if (schedule.kind !== 'ad_manual') {
      const config = schedule.config as { times?: string[]; days?: number[] }
      setTimes(config.times?.join(', ') ?? '')
      setDays(config.days && config.days.length > 0 ? config.days : [1, 2, 3, 4, 5, 6, 0])
    }

    setError(null)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  async function toggle(schedule: Schedule): Promise<void> {
    setBusy(true)
    try {
      await api.updateSchedule(schedule.id, { enabled: !schedule.enabled })
      if (editingId === schedule.id) {
        setEditingEnabled(!schedule.enabled)
      }
      await refresh()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(schedule: Schedule): Promise<void> {
    if (
      !(await confirm({
        title: 'Удалить расписание?',
        message: `Расписание «${schedule.name}» будет удалено.`,
        confirmLabel: 'Удалить'
      }))
    ) {
      return
    }

    setBusy(true)
    try {
      await api.deleteSchedule(schedule.id)
      if (editingId === schedule.id) {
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
          <h2 className="text-sm uppercase tracking-wide text-slate-400">Расписания показов</h2>
          <span className="text-xs text-slate-500">{schedules.length} шт.</span>
        </div>

        {schedules.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Расписаний пока нет. Кампании без расписания запускаются только вручную.
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {schedules.map((schedule) => (
              <li
                key={schedule.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg py-3 ${
                  editingId === schedule.id ? 'bg-sky-950/30 px-2' : ''
                }`}
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {schedule.name}
                    <span
                      className={`ml-2 rounded px-2 py-0.5 text-xs ${
                        schedule.enabled
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {schedule.enabled ? 'вкл' : 'выкл'}
                    </span>
                    {editingId === schedule.id && (
                      <span className="ml-2 rounded bg-sky-950 px-2 py-0.5 text-xs text-sky-300">
                        редактируется
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {KIND_LABELS[schedule.kind] ?? schedule.kind} · {scheduleSummary(schedule)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className={ghostButtonClass}
                    disabled={busy}
                    onClick={() => startEdit(schedule)}
                  >
                    Изменить
                  </button>
                  <button
                    type="button"
                    className={ghostButtonClass}
                    disabled={busy}
                    onClick={() => void toggle(schedule)}
                  >
                    {schedule.enabled ? 'Выключить' : 'Включить'}
                  </button>
                  <button
                    type="button"
                    className={dangerButtonClass}
                    disabled={busy}
                    onClick={() => void remove(schedule)}
                  >
                    Удалить
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-sm uppercase tracking-wide text-slate-400">
          {editingId ? 'Редактирование расписания' : 'Новое расписание'}
        </h2>

        <form ref={formRef} onSubmit={createSchedule} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Название
            <input
              className={inputClass}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например, Каждый час"
              required
            />
          </label>

          <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
            Тип
            <select
              className={inputClass}
              value={kind}
              onChange={(event) => setKind(event.target.value as ScheduleKind)}
            >
              <option value="ad_interval">Каждые N минут</option>
              <option value="ad_cron">В заданное время</option>
              <option value="ad_manual">Только вручную</option>
              <option value="screen_off">Выключение экрана</option>
              <option value="screen_on">Включение экрана</option>
            </select>
          </label>

          {kind === 'ad_interval' && (
            <>
              <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
                Интервал, минут
                <input
                  className={inputClass}
                  type="number"
                  min={1}
                  max={1440}
                  value={everyMinutes}
                  onChange={(event) => setEveryMinutes(Number(event.target.value) || 1)}
                />
              </label>

              <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400">
                Точка отсчёта
                <select
                  className={inputClass}
                  value={anchor}
                  onChange={(event) => setAnchor(event.target.value as 'playback' | 'clock')}
                >
                  <option value="playback">От старта эфира</option>
                  <option value="clock">По часам</option>
                </select>
              </label>
            </>
          )}

          {(kind === 'ad_cron' || kind === 'screen_on' || kind === 'screen_off') && (
            <>
              <label className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
                {kind === 'screen_off'
                  ? 'Время выключения экрана (через запятую, ЧЧ:ММ)'
                  : kind === 'screen_on'
                    ? 'Время включения экрана (через запятую, ЧЧ:ММ)'
                    : 'Время показа (через запятую, ЧЧ:ММ)'}
                <input
                  className={inputClass}
                  value={times}
                  onChange={(event) => setTimes(event.target.value)}
                  placeholder="09:00, 12:00, 18:00"
                />
              </label>

              <div className="space-y-1 text-xs uppercase tracking-wide text-slate-400 sm:col-span-2">
                Дни недели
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
            </>
          )}

          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={busy}>
              {editingId ? 'Сохранить' : 'Создать расписание'}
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
