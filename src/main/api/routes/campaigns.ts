import type { FastifyPluginAsync } from 'fastify'
import {
  campaignInputSchema,
  campaignUpdateSchema
} from '../../../shared/schemas'
import { adEngine } from '../../services/ads/engine'
import {
  createCampaign,
  deleteCampaign,
  getCampaign,
  getAsset,
  getSchedule,
  listCampaignsWithRelations,
  updateCampaign
} from '../../services/ads/repository'
import { requireAuth } from '../guards'

export const campaignRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/campaigns', async () => listCampaignsWithRelations())

  fastify.post('/api/campaigns', async (request, reply) => {
    const parsed = campaignInputSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    if (!getAsset(parsed.data.assetId) || parsed.data.items?.some((item) => !getAsset(item.assetId))) {
      return reply.code(404).send({ error: 'asset_not_found' })
    }
    if (parsed.data.scheduleId && !getSchedule(parsed.data.scheduleId)) {
      return reply.code(404).send({ error: 'schedule_not_found' })
    }

    const campaign = createCampaign(parsed.data)
    adEngine.invalidate()
    return reply.code(201).send(campaign)
  })

  fastify.put('/api/campaigns/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const existing = getCampaign(id)
    if (!existing) {
      return reply.code(404).send({ error: 'campaign_not_found' })
    }

    const parsed = campaignUpdateSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    const merged = { ...existing, ...parsed.data }
    const validated = campaignInputSchema.safeParse(merged)
    if (!validated.success) {
      return reply.code(400).send({ error: 'validation', issues: validated.error.issues })
    }

    if (!getAsset(validated.data.assetId) || validated.data.items?.some((item) => !getAsset(item.assetId))) {
      return reply.code(404).send({ error: 'asset_not_found' })
    }
    if (validated.data.scheduleId && !getSchedule(validated.data.scheduleId)) {
      return reply.code(404).send({ error: 'schedule_not_found' })
    }

    const campaign = updateCampaign(id, validated.data)
    adEngine.invalidate()
    return campaign
  })

  fastify.delete('/api/campaigns/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    if (!getCampaign(id)) {
      return reply.code(404).send({ error: 'campaign_not_found' })
    }

    deleteCampaign(id)
    adEngine.invalidate()
    return { ok: true }
  })
}
