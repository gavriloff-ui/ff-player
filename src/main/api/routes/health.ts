import { app } from 'electron'
import type { FastifyPluginAsync } from 'fastify'
import type { HealthInfo } from '../../../shared/types'
import { getPlayerState } from '../../services/playerBridge'
import { getSettings } from '../../services/settings'

const startedAt = Date.now()

export const healthRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/health', async (): Promise<HealthInfo> => {
    return {
      ok: true,
      version: app.getVersion(),
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      player: getPlayerState(),
      adsEnabled: getSettings().adsEnabled
    }
  })
}
