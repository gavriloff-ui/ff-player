import type { FastifyInstance, FastifyPluginAsync } from 'fastify'
import { mailReportSchema } from '../../../shared/schemas'
import type { MailTestResult } from '../../../shared/types'
import { logSystemEvent } from '../../services/ads/repository'
import {
  collectReport,
  renderReportHtml,
  renderReportText,
  reportSubject,
  resolveReportRange
} from '../../services/report'
import { splitRecipients } from '../../../shared/mail'
import { getSecret, getSettings, MAIL_PASSWORD_KEY } from '../../services/settings'
import { sendMail, type SmtpConfig } from '../../services/smtp'
import { requireAuth } from '../guards'

export function smtpConfigFromSettings(): SmtpConfig | null {
  const settings = getSettings()
  const password = getSecret(MAIL_PASSWORD_KEY)

  if (!settings.mailHost || !settings.mailFrom) {
    return null
  }

  return {
    host: settings.mailHost,
    port: settings.mailPort,
    security:
      settings.mailSecurity === 'starttls' || settings.mailSecurity === 'none'
        ? settings.mailSecurity
        : 'tls',
    user: settings.mailUser || null,
    password: settings.mailUser ? password : null,
    from: settings.mailFrom
  }
}

/** Sends the HTML report for the given range and returns the recipient count. */
export async function sendReportMail(range: Partial<{ from: string; to: string }> = {}): Promise<number> {
  const settings = getSettings()
  const config = smtpConfigFromSettings()
  const recipients = splitRecipients(settings.mailTo)

  if (!config) {
    throw new Error('mail_not_configured')
  }
  if (recipients.length === 0) {
    throw new Error('mail_no_recipients')
  }

  const report = collectReport(resolveReportRange(range))
  const ignored = (settings.mailTo.match(/[^\s,;]+/g) ?? []).length - recipients.length
  await sendMail(config, {
    to: recipients,
    subject: reportSubject(report),
    html: renderReportHtml(report),
    text: renderReportText(report)
  })

  logSystemEvent('info', 'mail_report_sent', 'statistics report sent', {
    recipients: recipients.length,
    ignored,
    from: report.range.from,
    to: report.range.to
  })

  return recipients.length
}

export function registerMailRoutes(server: FastifyInstance): void {
  server.post('/api/mail/test', async (_request, reply) => {
    try {
      const recipients = await sendReportMail()
      return { ok: true, recipients } satisfies MailTestResult
    } catch (error) {
      logSystemEvent('warn', 'mail_report_failed', 'test report failed', {
        error: (error as Error).message
      })
      return reply.code(400).send({ error: (error as Error).message })
    }
  })

  server.post('/api/mail/report', async (request, reply) => {
    const parsed = mailReportSchema.safeParse(request.body ?? {})
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation' })
    }
    try {
      const recipients = await sendReportMail(parsed.data)
      return { ok: true, recipients }
    } catch (error) {
      if ((error as Error).message === 'mail_not_configured') {
        return reply.code(400).send({ error: 'Сначала укажите SMTP-сервер, отправителя и получателей в настройках' })
      }
      if ((error as Error).message === 'mail_no_recipients') {
        return reply.code(400).send({ error: 'Список получателей пуст или содержит неверные адреса' })
      }
      logSystemEvent('warn', 'mail_report_failed', 'statistics report failed', {
        error: (error as Error).message
      })
      return reply.code(400).send({ error: `Не удалось отправить отчёт: ${(error as Error).message}` })
    }
  })
}

export const mailRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)
  registerMailRoutes(fastify)
}
