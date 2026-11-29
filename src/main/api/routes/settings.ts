import type { FastifyPluginAsync } from 'fastify'
import { settingsPatchSchema } from '../../../shared/schemas'
import { getSettings, updateSettings } from '../../services/settings'
import { requireAuth } from '../guards'

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/settings', async () => getSettings())

  fastify.put('/api/settings', async (request, reply) => {
    const parsed = settingsPatchSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    return updateSettings(parsed.data)
  })
}
