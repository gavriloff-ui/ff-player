import type { FastifyPluginAsync } from 'fastify'
import { app } from 'electron'
import { settingsPatchSchema } from '../../../shared/schemas'
import { joinRecipients, splitRecipients } from '../../../shared/mail'
import {
  getSettings,
  normalizeMailHost,
  setMailPassword,
  updateSettings
} from '../../services/settings'
import { setMonitorPower } from '../../services/monitor'
import { adEngine } from '../../services/ads/engine'
import { screenScheduler } from '../../services/screen'
import { checkForUpdates } from '../../services/updater'
import { sendPlayerCommand } from '../../services/playerBridge'
import { requireAuth } from '../guards'

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/settings', async () => getSettings())

  fastify.put('/api/settings', async (request, reply) => {
    const parsed = settingsPatchSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }
    const { mailPassword, ...patch } = parsed.data
    if (typeof mailPassword === 'string') {
      setMailPassword(mailPassword)
    }
    if (patch.mailHost !== undefined) {
      patch.mailHost = normalizeMailHost(patch.mailHost)
    }
    if (patch.mailTo !== undefined) {
      patch.mailTo = joinRecipients(splitRecipients(patch.mailTo))
    }
    const updated = updateSettings(patch)
    if ('screenBlank' in parsed.data) {
      screenScheduler.refresh()
    }
    if ('monitorPower' in parsed.data) {
      setMonitorPower(parsed.data.monitorPower ? !screenScheduler.isBlank() : true)
    }
    if (parsed.data.autoUpdate) {
      void checkForUpdates('auto')
    }
    if ('autoStart' in parsed.data && app.isPackaged && process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: parsed.data.autoStart })
    }
    if ('continuousAds' in parsed.data || 'continuousAdsCampaignId' in parsed.data) {
      adEngine.invalidate()
    }
    if ('radioUrl' in parsed.data || 'radioEnabled' in parsed.data) {
      sendPlayerCommand({ type: 'radio', url: updated.radioUrl, enabled: updated.radioEnabled })
    }
    return updated
  })
}
