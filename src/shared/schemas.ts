import { z } from 'zod'

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export const credentialsSchema = z.object({
  login: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(200)
})

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200)
})

export const channelInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().url().max(2048),
  logo: z.string().url().max(2048).nullish(),
  enabled: z.boolean().optional()
})

export const channelUpdateSchema = channelInputSchema.partial()

export const channelImportSchema = z.object({
  content: z.string().min(1).max(5 * 1024 * 1024)
})

export const radioStationInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().url().max(2048),
  logo: z.string().url().max(2048).nullish(),
  genre: z.string().trim().max(120).nullish(),
  enabled: z.boolean().optional()
})

export const radioStationUpdateSchema = radioStationInputSchema.partial()

export const radioImportSchema = z.object({
  content: z.string().min(1).max(5 * 1024 * 1024)
})

export const radioReorderSchema = z.object({
  ids: z.array(z.string().min(1)).max(5000)
})

export const playerCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('play') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('stop') }),
  z.object({ type: z.literal('volume'), volume: z.number().min(0).max(1) }),
  z.object({ type: z.literal('restore') }),
  z.object({
    type: z.literal('channel'),
    channelId: z.string().min(1),
    channelName: z.string().min(1),
    channelUrl: z.string().url()
  }),
  z.object({
    type: z.literal('ad-prepare'),
    ad: z.object({
      campaignId: z.string().nullable(),
      assetId: z.string().min(1),
      name: z.string().min(1),
      url: z.string().min(1),
      durationMs: z.number().int().min(0)
    })
  }),
  z.object({
    type: z.literal('ad-play'),
    ad: z.object({
      campaignId: z.string().nullable(),
      assetId: z.string().min(1),
      name: z.string().min(1),
      url: z.string().min(1),
      durationMs: z.number().int().min(0)
    })
  }),
  z.object({ type: z.literal('ad-stop') }),
  z.object({ type: z.literal('screen'), blank: z.boolean() })
])

export const settingsPatchSchema = z
  .object({
    panelPort: z.number().int().min(1024).max(65535).optional(),
    adsEnabled: z.boolean().optional(),
    volume: z.number().min(0).max(1).optional(),
    kiosk: z.boolean().optional(),
    autoStart: z.boolean().optional(),
    screenBlank: z.boolean().optional(),
    monitorPower: z.boolean().optional(),
    autoUpdate: z.boolean().optional(),
    radioUrl: z.string().url().max(2048).nullable().optional(),
    radioEnabled: z.boolean().optional(),
    restoreChannel: z.boolean().optional(),
    lastChannelId: z.string().nullable().optional(),
    radioDuringAds: z.boolean().optional(),
    mailEnabled: z.boolean().optional(),
    mailHost: z.string().trim().max(255).optional(),
    mailPort: z.number().int().min(1).max(65535).optional(),
    mailSecurity: z.enum(['tls', 'starttls', 'none']).optional(),
    mailUser: z.string().trim().max(255).optional(),
    mailFrom: z.union([z.literal(''), z.string().email().max(255)]).optional(),
    mailTo: z.string().max(1024).optional(),
    mailAutoDaily: z.boolean().optional(),
    mailDailyTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    mailPassword: z.string().max(512).optional(),
    continuousAds: z.boolean().optional(),
    continuousAdsCampaignId: z.string().nullable().optional()
  })
  .strict()

export const mailReportSchema = z
  .object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional()
  })
  .strict()

export const statsRangeSchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional()
})

export const intervalConfigSchema = z.object({
  everyMinutes: z.number().int().min(1).max(1440),
  anchor: z.enum(['playback', 'clock'])
})

export const cronConfigSchema = z.object({
  times: z.array(z.string().regex(TIME_PATTERN)).min(1).max(96),
  days: z.array(z.number().int().min(0).max(6)).min(1)
})

export const scheduleInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['ad_interval', 'ad_cron', 'ad_manual', 'screen_on', 'screen_off']),
    config: z.union([intervalConfigSchema, cronConfigSchema, z.object({})]).default({}),
    enabled: z.boolean().optional()
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'ad_interval' && !('everyMinutes' in value.config)) {
      ctx.addIssue({ code: 'custom', message: 'interval_config_required', path: ['config'] })
    }
    if (value.kind === 'ad_cron' && !('times' in value.config)) {
      ctx.addIssue({ code: 'custom', message: 'cron_config_required', path: ['config'] })
    }
    if (
      (value.kind === 'screen_on' || value.kind === 'screen_off') &&
      !('times' in value.config)
    ) {
      ctx.addIssue({ code: 'custom', message: 'cron_config_required', path: ['config'] })
    }
  })

export const scheduleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  kind: z.enum(['ad_interval', 'ad_cron', 'ad_manual', 'screen_on', 'screen_off']).optional(),
  config: z.union([intervalConfigSchema, cronConfigSchema, z.object({})]).optional(),
  enabled: z.boolean().optional()
})

export const campaignInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    assetId: z.string().min(1),
    scheduleId: z.string().min(1).nullable().optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(100).optional(),
    weight: z.number().int().min(1).max(100).optional(),
    startsAt: z.string().datetime({ offset: true }).nullable().optional(),
    endsAt: z.string().datetime({ offset: true }).nullable().optional(),
    daysMask: z.number().int().min(0).max(127).optional(),
    timeFrom: z.string().regex(TIME_PATTERN).nullable().optional(),
    timeTo: z.string().regex(TIME_PATTERN).nullable().optional(),
    maxPerDay: z.number().int().min(1).max(1000).nullable().optional(),
    minGapMin: z.number().int().min(0).max(10080).nullable().optional(),
    items: z
      .array(z.object({ assetId: z.string().min(1), repeats: z.number().int().min(1).max(20) }))
      .min(1)
      .max(100)
      .optional()
  })
  .superRefine((value, ctx) => {
    if ((value.timeFrom === null) !== (value.timeTo === null) && value.timeFrom !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'time_window_incomplete', path: ['timeFrom'] })
    }
    if (value.startsAt && value.endsAt && new Date(value.startsAt) > new Date(value.endsAt)) {
      ctx.addIssue({ code: 'custom', message: 'date_range_invalid', path: ['startsAt'] })
    }
  })

export const campaignUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  assetId: z.string().min(1).optional(),
  scheduleId: z.string().min(1).nullable().optional(),
  enabled: z.boolean().optional(),
  priority: z.number().int().min(0).max(100).optional(),
  weight: z.number().int().min(1).max(100).optional(),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  daysMask: z.number().int().min(0).max(127).optional(),
  timeFrom: z.string().regex(TIME_PATTERN).nullable().optional(),
  timeTo: z.string().regex(TIME_PATTERN).nullable().optional(),
  maxPerDay: z.number().int().min(1).max(1000).nullable().optional(),
  minGapMin: z.number().int().min(0).max(10080).nullable().optional(),
  items: z.array(z.object({ assetId: z.string().min(1), repeats: z.number().int().min(1).max(20) })).min(1).max(100).optional()
})

export const adRenameSchema = z.object({
  name: z.string().trim().min(1).max(120)
})

export const adPlayNowSchema = z.object({
  assetId: z.string().min(1),
  campaignId: z.string().min(1).nullable().optional()
})
