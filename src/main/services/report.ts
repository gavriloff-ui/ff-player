import type { AdStatsRow, StatsDailyPoint, StatsSummary } from '../../shared/types'
import { getDb } from './db'
import { getPanelInfo } from './network'
import { getPlayerState } from './playerBridge'

const DAY_MS = 24 * 60 * 60 * 1000

export interface ReportRange {
  from: string
  to: string
}

export interface ReportData {
  range: ReportRange
  summary: StatsSummary
  ads: AdStatsRow[]
  daily: StatsDailyPoint[]
  channelWatch: Array<{ name: string; seconds: number }>
  errors: Array<{ code: string; message: string; createdAt: string }>
  currentChannel: string | null
  generatedAt: string
}

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function resolveReportRange(input: Partial<ReportRange> = {}): ReportRange {
  const now = new Date()
  const to = input.to ? new Date(input.to) : now
  const from = input.from ? new Date(input.from) : new Date(to.getTime() - 7 * DAY_MS)
  return { from: from.toISOString(), to: to.toISOString() }
}

export function collectReport(range: ReportRange): ReportData {
  const db = getDb()

  const ads = db
    .prepare(
      'SELECT COUNT(*) AS plays, COALESCE(SUM(completed), 0) AS completed FROM ad_plays WHERE started_at >= ? AND started_at <= ?'
    )
    .get(range.from, range.to) as { plays: number; completed: number }

  const sessions = db
    .prepare(
      'SELECT COALESCE(SUM(seconds), 0) AS seconds FROM channel_sessions WHERE started_at >= ? AND started_at <= ?'
    )
    .get(range.from, range.to) as { seconds: number }

  const errorRows = db
    .prepare(
      "SELECT code, message, created_at FROM system_events WHERE level = 'error' AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC LIMIT 10"
    )
    .all(range.from, range.to) as Array<{ code: string; message: string; created_at: string }>

  const channelRows = db
    .prepare(
      `SELECT COALESCE(c.name, s.channel_id) AS name, COALESCE(SUM(s.seconds), 0) AS seconds
       FROM channel_sessions s
       LEFT JOIN channels c ON c.id = s.channel_id
       WHERE s.started_at >= ? AND s.started_at <= ?
       GROUP BY s.channel_id
       ORDER BY seconds DESC`
    )
    .all(range.from, range.to) as Array<{ name: string; seconds: number }>

  const adRows = db
    .prepare(
      `SELECT p.asset_id AS assetId,
              COALESCE(a.name, p.asset_id) AS name,
              COUNT(*) AS plays,
              COALESCE(SUM(p.completed), 0) AS completed,
              COALESCE(SUM(p.watched_ms), 0) AS watchedMs
       FROM ad_plays p
       LEFT JOIN ad_assets a ON a.id = p.asset_id
       WHERE p.started_at >= ? AND p.started_at <= ?
       GROUP BY p.asset_id
       ORDER BY plays DESC, name ASC`
    )
    .all(range.from, range.to) as Array<{
    assetId: string
    name: string
    plays: number
    completed: number
    watchedMs: number
  }>

  const playRows = db
    .prepare('SELECT started_at, completed FROM ad_plays WHERE started_at >= ? AND started_at <= ?')
    .all(range.from, range.to) as Array<{ started_at: string; completed: number }>

  const buckets = new Map<string, StatsDailyPoint>()
  const cursor = new Date(range.from)
  cursor.setHours(0, 0, 0, 0)
  const last = new Date(range.to)
  while (cursor <= last) {
    const key = localDateKey(cursor)
    buckets.set(key, { date: key, plays: 0, completed: 0 })
    cursor.setDate(cursor.getDate() + 1)
  }
  for (const row of playRows) {
    const bucket = buckets.get(localDateKey(new Date(row.started_at)))
    if (bucket) {
      bucket.plays += 1
      bucket.completed += row.completed
    }
  }

  return {
    range,
    summary: {
      from: range.from,
      to: range.to,
      adPlays: ads.plays,
      adCompleted: ads.completed,
      watchSeconds: sessions.seconds,
      errors: errorRows.length
    },
    ads: adRows.map((row) => ({
      assetId: row.assetId,
      name: row.name,
      plays: row.plays,
      completed: row.completed,
      watchSeconds: Math.round(row.watchedMs / 1000)
    })),
    daily: [...buckets.values()],
    channelWatch: channelRows,
    errors: errorRows.map((row) => ({
      code: row.code,
      message: row.message,
      createdAt: row.created_at
    })),
    currentChannel: getPlayerState().channelName,
    generatedAt: new Date().toISOString()
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return `${hours} ч ${minutes} мин`
  return `${minutes} мин ${total % 60} с`
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
}

/** Renders a self-contained HTML report (inline styles work in mail clients). */
export function renderReportHtml(report: ReportData): string {
  const { summary } = report
  const completion =
    summary.adPlays > 0 ? Math.round((summary.adCompleted / summary.adPlays) * 100) : 0
  const panel = getPanelInfo()

  const card = (label: string, value: string): string =>
    `<td style="padding:12px 16px;background:#f1f5f9;border-radius:10px;">
       <div style="font-size:12px;color:#64748b;">${escapeHtml(label)}</div>
       <div style="font-size:22px;font-weight:700;color:#0f172a;margin-top:4px;">${escapeHtml(value)}</div>
     </td>`

  const adRows =
    report.ads.length > 0
      ? report.ads
          .slice(0, 15)
          .map(
            (row) =>
              `<tr>
                 <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(row.name)}</td>
                 <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${row.plays}</td>
                 <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${row.completed}</td>
                 <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatDuration(row.watchSeconds)}</td>
               </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="padding:10px;color:#64748b;">За период показов не было</td></tr>`

  const dailyRows = report.daily
    .map(
      (point) =>
        `<tr>
           <td style="padding:4px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(point.date)}</td>
           <td style="padding:4px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${point.plays}</td>
           <td style="padding:4px 8px;border-bottom:1px solid #e2e8f0;text-align:right;">${point.completed}</td>
         </tr>`
    )
    .join('')

  const errorRows =
    report.errors.length > 0
      ? report.errors
          .map(
            (row) =>
              `<li style="margin-bottom:4px;"><code style="color:#b91c1c;">${escapeHtml(row.code)}</code> — ${escapeHtml(row.message)} <span style="color:#94a3b8;">(${formatDate(row.createdAt)})</span></li>`
          )
          .join('')
      : '<li style="color:#16a34a;">ошибок нет</li>'

  return `<!doctype html>
<html lang="ru"><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:680px;margin:0 auto;">
    <h1 style="font-size:20px;margin:0 0 4px;">FF Player — отчёт</h1>
    <p style="margin:0 0 20px;color:#64748b;font-size:13px;">
      Период: ${escapeHtml(formatDate(report.range.from))} — ${escapeHtml(formatDate(report.range.to))}<br />
      Сформирован: ${escapeHtml(formatDate(report.generatedAt))}
    </p>

    <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:separate;border-spacing:10px 0;margin-bottom:18px;">
      <tr>
        ${card('Показы рекламы', String(summary.adPlays))}
        ${card('Досмотры', `${summary.adCompleted} (${completion}%)`)}
        ${card('Время в эфире', formatDuration(summary.watchSeconds))}
        ${card('Ошибки', String(summary.errors))}
      </tr>
    </table>

    <h2 style="font-size:15px;margin:0 0 8px;">Ролики</h2>
    <table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px;">
      <tr>
        <th style="text-align:left;padding:6px 8px;background:#e2e8f0;">Ролик</th>
        <th style="text-align:right;padding:6px 8px;background:#e2e8f0;">Показы</th>
        <th style="text-align:right;padding:6px 8px;background:#e2e8f0;">Досмотры</th>
        <th style="text-align:right;padding:6px 8px;background:#e2e8f0;">Просмотрено</th>
      </tr>
      ${adRows}
    </table>

    <h2 style="font-size:15px;margin:0 0 8px;">По дням</h2>
    <table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px;">
      <tr>
        <th style="text-align:left;padding:4px 8px;background:#e2e8f0;">Дата</th>
        <th style="text-align:right;padding:4px 8px;background:#e2e8f0;">Показы</th>
        <th style="text-align:right;padding:4px 8px;background:#e2e8f0;">Досмотры</th>
      </tr>
      ${dailyRows}
    </table>

    <h2 style="font-size:15px;margin:0 0 8px;">Эфир</h2>
    <p style="margin:0 0 18px;font-size:13px;">
      Сейчас в эфире: <strong>${escapeHtml(report.currentChannel ?? 'канал не выбран')}</strong>
      ${
        report.channelWatch.length > 0
          ? `<br />По каналам: ${report.channelWatch
              .map((row) => `${escapeHtml(row.name)} — ${formatDuration(row.seconds)}`)
              .join(', ')}`
          : ''
      }
    </p>

    <h2 style="font-size:15px;margin:0 0 8px;">Последние ошибки</h2>
    <ul style="padding-left:18px;font-size:13px;margin:0 0 18px;">${errorRows}</ul>

    <p style="font-size:12px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:10px;">
      Панель управления: ${panel.urls.map((url) => escapeHtml(url)).join(', ')}
    </p>
  </div>
</body></html>`
}

export function renderReportText(report: ReportData): string {
  const { summary } = report
  const completion =
    summary.adPlays > 0 ? Math.round((summary.adCompleted / summary.adPlays) * 100) : 0
  return [
    'FF Player — отчёт',
    `Период: ${formatDate(report.range.from)} — ${formatDate(report.range.to)}`,
    '',
    `Показы рекламы: ${summary.adPlays}`,
    `Досмотры: ${summary.adCompleted} (${completion}%)`,
    `Время в эфире: ${formatDuration(summary.watchSeconds)}`,
    `Ошибки: ${summary.errors}`,
    '',
    'Ролики:',
    ...report.ads
      .slice(0, 15)
      .map((row) => `  ${row.name}: ${row.plays} показов, ${row.completed} досмотров`),
    '',
    `Сейчас в эфире: ${report.currentChannel ?? 'канал не выбран'}`,
    `Отчёт сформирован: ${formatDate(report.generatedAt)}`
  ].join('\n')
}

export function reportSubject(report: ReportData): string {
  const date = new Date(report.range.to)
  const stamp = date.toLocaleDateString('ru-RU')
  return `FF Player — отчёт за ${stamp}`
}
