import type { FastifyPluginAsync } from 'fastify'
import { listSystemEvents } from '../../services/ads/repository'
import { requireAuth } from '../guards'

export const logRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/logs', async (request) => {
    const query = request.query as { limit?: string }
    const parsed = Number(query.limit)
    const limit = Number.isFinite(parsed) ? Math.min(500, Math.max(1, Math.round(parsed))) : 100
    return listSystemEvents(limit)
  })
}
