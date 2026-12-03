import { randomUUID } from 'node:crypto'
import { rename, rm, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { RadioStation } from '../../../shared/types'
import { radioPath } from '../ads/storage'
import { logSystemEvent } from '../ads/repository'
import { getDb } from '../db'

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wav'])
const MAX_TRACK_BYTES = 200 * 1024 * 1024

export class RadioFileError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'RadioFileError'
  }
}

export function isLocalTrackUrl(url: string): boolean {
  return url.startsWith('ffmedia://media/radio/')
}

/** Copies an uploaded MP3 into the app folder so it plays without internet. */
export async function storeRadioTrack(input: {
  tempPath: string
  originalName: string
  name?: string
}): Promise<RadioStation> {
  const ext = extname(input.originalName).toLowerCase()
  if (!AUDIO_EXTENSIONS.has(ext)) {
    throw new RadioFileError('unsupported_format')
  }

  const info = await stat(input.tempPath)
  if (info.size === 0) {
    throw new RadioFileError('empty_file')
  }
  if (info.size > MAX_TRACK_BYTES) {
    throw new RadioFileError('file_too_large')
  }

  const id = randomUUID()
  const relative = `${id}${ext}`
  await rename(input.tempPath, radioPath(relative))

  const title = (input.name?.trim() || basename(input.originalName, ext)).slice(0, 120)
  const url = `ffmedia://media/radio/${relative}`
  const db = getDb()
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS value FROM radio_stations')
    .get() as { value: number }

  const station: RadioStation = {
    id,
    name: title || 'Аудиофайл',
    url,
    logo: null,
    genre: 'Локальный файл',
    sortOrder: maxOrder.value + 1,
    enabled: true,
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
    1,
    station.createdAt
  )

  logSystemEvent('info', 'radio_track_added', 'local radio track added', {
    stationId: station.id,
    sizeBytes: info.size
  })

  return station
}

/** Removes the stored file of a local track (remote streams are left alone). */
export async function removeRadioTrackFile(url: string): Promise<void> {
  if (!isLocalTrackUrl(url)) {
    return
  }
  const relative = url.slice('ffmedia://media/radio/'.length)
  try {
    await rm(radioPath(relative), { force: true })
  } catch {
    // The file may already be gone; the row removal is what matters.
  }
}
