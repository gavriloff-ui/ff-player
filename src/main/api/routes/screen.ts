import type { FastifyPluginAsync } from 'fastify'
import { screenScheduler } from '../../services/screen'
import { requireAuth } from '../guards'

export const screenRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.post('/api/screen/blank', async () => {
    screenScheduler.setBlank(true)
    return { ok: true }
  })

  fastify.post('/api/screen/wake', async () => {
    screenScheduler.setBlank(false)
    return { ok: true }
  })
}
