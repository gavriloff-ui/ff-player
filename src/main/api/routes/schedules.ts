import type { FastifyPluginAsync } from 'fastify'
import { scheduleInputSchema, scheduleUpdateSchema } from '../../../shared/schemas'
import { adEngine } from '../../services/ads/engine'
import { screenScheduler } from '../../services/screen'
import {
  createSchedule,
  deleteSchedule,
  getSchedule,
  listSchedules,
  updateSchedule
} from '../../services/ads/repository'
import { requireAuth } from '../guards'

export const scheduleRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/schedules', async () => listSchedules())

  fastify.post('/api/schedules', async (request, reply) => {
    const parsed = scheduleInputSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    const schedule = createSchedule(parsed.data)
    adEngine.invalidate()
    if (schedule.kind === 'screen_on' || schedule.kind === 'screen_off') {
      screenScheduler.refresh()
    }
    return reply.code(201).send(schedule)
  })

  fastify.put('/api/schedules/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const existing = getSchedule(id)
    if (!existing) {
      return reply.code(404).send({ error: 'schedule_not_found' })
    }

    const parsed = scheduleUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    const merged = { ...existing, ...parsed.data }
    const validated = scheduleInputSchema.safeParse(merged)
    if (!validated.success) {
      return reply.code(400).send({ error: 'validation', issues: validated.error.issues })
    }

    const schedule = updateSchedule(id, validated.data)
    if (!schedule) {
      return reply.code(404).send({ error: 'schedule_not_found' })
    }
    adEngine.invalidate()
    if (schedule.kind === 'screen_on' || schedule.kind === 'screen_off') {
      screenScheduler.refresh()
    }
    return schedule
  })

  fastify.delete('/api/schedules/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const existing = getSchedule(id)
    if (!existing) {
      return reply.code(404).send({ error: 'schedule_not_found' })
    }

    deleteSchedule(id)
    adEngine.invalidate()
    if (existing.kind === 'screen_on' || existing.kind === 'screen_off') {
      screenScheduler.refresh()
    }
    return { ok: true }
  })
}
