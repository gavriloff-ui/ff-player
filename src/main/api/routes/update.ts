import type { FastifyPluginAsync } from 'fastify'
import { checkForUpdates, getUpdateStatus, installUpdate } from '../../services/updater'
import { requireAuth } from '../guards'

export const updateRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/update', async () => getUpdateStatus())

  fastify.post('/api/update/check', async () => {
    void checkForUpdates('manual')
    return getUpdateStatus()
  })

  fastify.post('/api/update/install', async (_request, reply) => {
    if (!installUpdate()) {
      return reply.code(409).send({ error: 'update_not_ready' })
    }
    return { ok: true }
  })
}
