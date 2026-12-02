import type { FastifyPluginAsync } from 'fastify'
import { channelImportSchema, channelInputSchema, channelUpdateSchema } from '../../../shared/schemas'
import {
  checkChannel,
  createChannel,
  deleteChannel,
  getChannel,
  importM3uChannels,
  listChannels,
  updateChannel
} from '../../services/channels'
import { getPlayerState, sendPlayerCommand } from '../../services/playerBridge'
import { getSettings, updateSettings } from '../../services/settings'
import { requireAuth } from '../guards'

export const channelRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/channels', async () => listChannels())

  fastify.post('/api/channels', async (request, reply) => {
    const parsed = channelInputSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    return reply.code(201).send(createChannel(parsed.data))
  })

  fastify.post('/api/channels/import', async (request, reply) => {
    const parsed = channelImportSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    return importM3uChannels(parsed.data.content)
  })

  fastify.put('/api/channels/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const parsed = channelUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    const channel = updateChannel(id, parsed.data)
    if (!channel) {
      return reply.code(404).send({ error: 'channel_not_found' })
    }
    // Push edits of the on-air channel to the player right away.
    if (getPlayerState().channelId === id) {
      sendPlayerCommand({
        type: 'channel',
        channelId: channel.id,
        channelName: channel.name,
        channelUrl: channel.url,
        channelLogo: channel.logo
      })
    }
    return channel
  })

  fastify.post('/api/channels/:id/check', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = await checkChannel(id)
    if (!result) {
      return reply.code(404).send({ error: 'channel_not_found' })
    }
    return result
  })

  fastify.delete('/api/channels/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    if (!getChannel(id)) {
      return reply.code(404).send({ error: 'channel_not_found' })
    }
    deleteChannel(id)
    if (getSettings().lastChannelId === id) {
      updateSettings({ lastChannelId: null })
    }
    return { ok: true }
  })
}
