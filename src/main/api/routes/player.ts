import type { FastifyPluginAsync } from 'fastify'
import { playerCommandSchema } from '../../../shared/schemas'
import { getChannel } from '../../services/channels'
import { getPlayerState, sendPlayerCommand } from '../../services/playerBridge'
import { requireAuth } from '../guards'

export const playerRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/player/state', async () => getPlayerState())

  fastify.post('/api/player/command', async (request, reply) => {
    const parsed = playerCommandSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    if (parsed.data.type === 'channel') {
      const channel = getChannel(parsed.data.channelId)
      if (!channel) {
        return reply.code(404).send({ error: 'channel_not_found' })
      }

      // Always forward the canonical name, URL and logo from the database so
      // the player shows the same channel as the control panel.
      sendPlayerCommand({
        ...parsed.data,
        channelName: channel.name,
        channelUrl: channel.url,
        channelLogo: channel.logo
      })
      return { ok: true }
    }

    sendPlayerCommand(parsed.data)
    return { ok: true }
  })
}
