import type { FastifyPluginAsync } from 'fastify'
import { playerCommandSchema } from '../../../shared/schemas'
import { getChannel } from '../../services/channels'
import { getRestoreChannel } from '../../services/channels'
import { getPlayerState, sendPlayerCommand } from '../../services/playerBridge'
import { getSettings, updateSettings } from '../../services/settings'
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

      // Remember the channel so it can be resumed after a restart.
      if (getSettings().lastChannelId !== channel.id) {
        updateSettings({ lastChannelId: channel.id })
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

    if (parsed.data.type === 'restore') {
      const last = getRestoreChannel()
      if (!last) {
        return reply.code(409).send({ error: 'no_last_channel' })
      }

      sendPlayerCommand({
        type: 'channel',
        channelId: last.id,
        channelName: last.name,
        channelUrl: last.url,
        channelLogo: last.logo
      })
      return { ok: true }
    }

    sendPlayerCommand(parsed.data)
    return { ok: true }
  })
}
