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

    deleteRadioStation(id)
    return { ok: true }
  })
}