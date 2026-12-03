import { randomUUID } from 'node:crypto'
import type { RadioImportResult, RadioStation } from '../../../shared/types'
import { getDb } from '../db'

interface RadioRow {
  id: string
  name: string
  url: string
  logo: string | null
  genre: string | null
  sort_order: number
  enabled: number
  created_at: string
}

function mapStation(row: RadioRow): RadioStation {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    logo: row.logo,
    genre: row.genre,
    sortOrder: row.sort_order,
    enabled: row.enabled === 1,
    createdAt: row.created_at
  }
}

export function listRadioStations(): RadioStation[] {
  const rows = getDb()
    .prepare('SELECT * FROM radio_stations ORDER BY sort_order ASC, created_at ASC')
    .all() as RadioRow[]
  return rows.map(mapStation)
}

export function getRadioStation(id: string): RadioStation | null {
  const row = getDb().prepare('SELECT * FROM radio_stations WHERE id = ?').get(id) as
    | RadioRow
    | undefined
  return row ? mapStation(row) : null
}

export function findRadioStationByUrl(url: string): RadioStation | null {
  const row = getDb().prepare('SELECT * FROM radio_stations WHERE url = ?').get(url) as
    | RadioRow
    | undefined
  return row ? mapStation(row) : null
}

export function createRadioStation(input: {
  name: string
  url: string
  logo?: string | null
  genre?: string | null
  enabled?: boolean
}): RadioStation {
  const db = getDb()
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM radio_stations')
    .get() as { value: number }

  const station: RadioStation = {
    id: randomUUID(),
    name: input.name,
    url: input.url,
    logo: input.logo ?? null,
    genre: input.genre ?? null,
    sortOrder: maxOrder.value + 1,
    enabled: input.enabled ?? true,
    createdAt: new Date().toISOString()
  }

  db.prepare(
    'INSERT INTO radio_stations (id, name, url, logo, genre, sort_order, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    station.id,
    station.name,
    station.url,
    station.logo,
    station.genre,
    station.sortOrder,
    station.enabled ? 1 : 0,
    station.createdAt
  )

  return station
}

interface ImportedStation {
  name: string
  url: string
  logo: string | null
  genre: string | null
}

function attribute(line: string, key: string): string | null {
  const match = new RegExp(`${key}=(?:"([^"]*)"|'([^']*)'|([^\\s,]+))`, 'i').exec(line)
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null
}

function parseExtInf(line: string): Pick<ImportedStation, 'name' | 'logo' | 'genre'> {
  const comma = line.lastIndexOf(',')
  const name = (comma >= 0 ? line.slice(comma + 1) : '').trim()
  const logo = attribute(line, 'tvg-logo')
  const genre = attribute(line, 'group-title') ?? attribute(line, 'tvg-group')
  return { name, logo: logo?.trim() || null, genre: genre?.trim() || null }
}

/**
 * Parses radio playlists in M3U/M3U8 format. Station names, logos (tvg-logo)
 * and genres (group-title or a following #EXTGRP line) are preserved.
 */
export function parseM3uRadio(content: string): { stations: ImportedStation[]; invalid: number } {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  const stations: ImportedStation[] = []
  let pending: Pick<ImportedStation, 'name' | 'logo' | 'genre'> | null = null
  let invalid = 0

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    if (line.startsWith('#EXTINF:')) {
      pending = parseExtInf(line)
      continue
    }
    if (line.startsWith('#EXTGRP:')) {
      if (pending) {
        pending = { ...pending, genre: line.slice('#EXTGRP:'.length).trim() || pending.genre }
      }
      continue
    }
    if (line.startsWith('#')) continue

    if (!pending) {
      invalid += 1
      continue
    }

    try {
      const url = new URL(line)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('unsupported protocol')
      }
      stations.push({
        name: pending.name || url.hostname,
        url: url.toString(),
        logo: pending.logo,
        genre: pending.genre
      })
    } catch {
      invalid += 1
    }
    pending = null
  }

  if (pending) invalid += 1
  return { stations, invalid }
}

export function importM3uRadio(content: string): RadioImportResult {
  const parsed = parseM3uRadio(content)
  const db = getDb()
  const existingUrls = new Set(
    (db.prepare('SELECT url FROM radio_stations').all() as Array<{ url: string }>).map(
      (row) => row.url
    )
  )
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM radio_stations')
    .get() as { value: number }
  const now = new Date().toISOString()
  const insert = db.prepare(
    'INSERT INTO radio_stations (id, name, url, logo, genre, sort_order, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
  let imported = 0
  let skipped = 0

  const save = db.transaction(() => {
    for (const station of parsed.stations) {
      if (existingUrls.has(station.url)) {
        skipped += 1
        continue
      }
      insert.run(
        randomUUID(),
        station.name,
        station.url,
        station.logo,
        station.genre,
        maxOrder.value + imported + 1,
        1,
        now
      )
      existingUrls.add(station.url)
      imported += 1
    }
  })
  save()

  return { imported, skipped, invalid: parsed.invalid }
}

export function updateRadioStation(
  id: string,
  patch: Partial<Pick<RadioStation, 'name' | 'url' | 'logo' | 'genre' | 'enabled' | 'sortOrder'>>
): RadioStation | null {
  const existing = getRadioStation(id)
  if (!existing) {
    return null
  }

  const next: RadioStation = { ...existing, ...patch }

  getDb()
    .prepare(
      'UPDATE radio_stations SET name = ?, url = ?, logo = ?, genre = ?, sort_order = ?, enabled = ? WHERE id = ?'
    )
    .run(
      next.name,
      next.url,
      next.logo,
      next.genre,
      next.sortOrder,
      next.enabled ? 1 : 0,
      id
    )

  return next
}

export function deleteRadioStation(id: string): boolean {
  const result = getDb().prepare('DELETE FROM radio_stations WHERE id = ?').run(id)
  return result.changes > 0
}

/** Persists the order of the given station ids; unknown ids are ignored. */
export function reorderRadioStations(ids: string[]): RadioStation[] {
  const db = getDb()
  const update = db.prepare('UPDATE radio_stations SET sort_order = ? WHERE id = ?')
  const apply = db.transaction(() => {
    ids.forEach((id, index) => update.run(index, id))
  })
  apply()
  return listRadioStations()
}