import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyPluginAsync } from 'fastify'
import type { RadioStation } from '../../../shared/types'
import {
  radioImportSchema,
  radioReorderSchema,
  radioStationInputSchema,
  radioStationUpdateSchema
} from '../../../shared/schemas'
import { sendPlayerCommand } from '../../services/playerBridge'
import {
  createRadioStation,
  deleteRadioStation,
  getRadioStation,
  importM3uRadio,
  listRadioStations,
  reorderRadioStations,
  updateRadioStation
} from '../../services/radio'
import {
  isLocalTrackUrl,
  RadioFileError,
  removeRadioTrackFile,
  storeRadioTrack
} from '../../services/radio/files'
import { getRadioDir } from '../../services/ads/storage'
import { getSettings, updateSettings } from '../../services/settings'
import { requireAuth } from '../guards'

export const radioRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/radio/stations', async () => listRadioStations())

  fastify.post('/api/radio/stations', async (request, reply) => {
    const parsed = radioStationInputSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    try {
      return reply.code(201).send(createRadioStation(parsed.data))
    } catch (error) {
      if ((error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return reply.code(409).send({ error: 'station_url_exists' })
      }
      throw error
    }
  })

  // Offline playback: the file is copied into the app folder and served
  // through ffmedia://, so it works without internet or a reachable stream.
  fastify.post('/api/radio/upload', async (request, reply) => {
    const data = await request.file()
    if (!data) {
      return reply.code(400).send({ error: 'file_required' })
    }

    const query = request.query as { name?: string }
    const tempPath = join(getRadioDir(), `tmp-${randomUUID()}`)

    try {
      await pipeline(data.file, createWriteStream(tempPath))
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send({ error: 'file_too_large' })
      }
      throw error
    }

    if (data.file.truncated) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      return reply.code(413).send({ error: 'file_too_large' })
    }

    try {
      const station = await storeRadioTrack({
        tempPath,
        originalName: data.filename,
        name: query.name
      })
      return reply.code(201).send(station)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      if (error instanceof RadioFileError) {
        return reply.code(400).send({ error: error.code })
      }
      request.log.error(error)
      return reply.code(500).send({ error: 'radio_store_failed' })
    }
  })

  fastify.post('/api/radio/import', async (request, reply) => {
    const parsed = radioImportSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    return importM3uRadio(parsed.data.content)
  })

  fastify.post('/api/radio/reorder', async (request, reply) => {
    const parsed = radioReorderSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    return reorderRadioStations(parsed.data.ids)
  })

  fastify.post('/api/radio/stations/:id/play', async (request, reply) => {
    const { id } = request.params as { id: string }
    const station = getRadioStation(id)
    if (!station) {
      return reply.code(404).send({ error: 'station_not_found' })
    }
    const updated = updateSettings({ radioUrl: station.url, radioEnabled: true })
    sendPlayerCommand({ type: 'radio', url: station.url, enabled: true })
    return updated
  })

  fastify.post('/api/radio/stop', async () => {
    const updated = updateSettings({ radioEnabled: false })
    sendPlayerCommand({ type: 'radio', url: updated.radioUrl, enabled: false })
    return updated
  })

  fastify.put('/api/radio/stations/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const parsed = radioStationUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    const existing = getRadioStation(id)
    if (!existing) {
      return reply.code(404).send({ error: 'station_not_found' })
    }

    let station: RadioStation | null = null
    try {
      station = updateRadioStation(id, parsed.data)
    } catch (error) {
      if ((error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return reply.code(409).send({ error: 'station_url_exists' })
      }
      throw error
    }
    if (!station) {
      return reply.code(404).send({ error: 'station_not_found' })
    }

    const settings = getSettings()
    if (settings.radioUrl === existing.url && station.url !== existing.url) {
      const updated = updateSettings({ radioUrl: station.url })
      sendPlayerCommand({ type: 'radio', url: station.url, enabled: updated.radioEnabled })
    }

    return station
  })

  fastify.delete('/api/radio/stations/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const station = getRadioStation(id)
    if (!station) {
      return reply.code(404).send({ error: 'station_not_found' })
    }

    const settings = getSettings()
    if (settings.radioUrl === station.url) {
      updateSettings({ radioUrl: null, radioEnabled: false })
      sendPlayerCommand({ type: 'radio', url: null, enabled: false })
    }
    if (isLocalTrackUrl(station.url)) {
      await removeRadioTrackFile(station.url)
    }

    deleteRadioStation(id)
    return { ok: true }
  })
}