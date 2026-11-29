import type { FastifyPluginAsync } from 'fastify'
import { app } from 'electron'
import { settingsPatchSchema } from '../../../shared/schemas'
import { getSettings, updateSettings } from '../../services/settings'
import { setMonitorPower } from '../../services/monitor'
import { screenScheduler } from '../../services/screen'
import { requireAuth } from '../guards'

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/settings', async () => getSettings())

  fastify.put('/api/settings', async (request, reply) => {
    const parsed = settingsPatchSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    const updated = updateSettings(parsed.data)
    if ('screenBlank' in parsed.data) {
      screenScheduler.refresh()
    }
    if ('monitorPower' in parsed.data) {
      setMonitorPower(parsed.data.monitorPower ? !screenScheduler.isBlank() : true)
    }
    if ('autoStart' in parsed.data && app.isPackaged && process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: parsed.data.autoStart })
    }
    return updated
  })
}
