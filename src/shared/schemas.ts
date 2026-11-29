import { z } from 'zod'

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

export const playerCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('play') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('stop') }),
  z.object({ type: z.literal('volume'), volume: z.number().min(0).max(1) }),
  z.object({
    type: z.literal('channel'),
    channelId: z.string().min(1),
    channelName: z.string().min(1),
    channelUrl: z.string().url()
  })
])

export const settingsPatchSchema = z
  .object({
    panelPort: z.number().int().min(1024).max(65535).optional(),
    adsEnabled: z.boolean().optional(),
    volume: z.number().min(0).max(1).optional(),
    kiosk: z.boolean().optional(),
    autoStart: z.boolean().optional(),
    screenBlank: z.boolean().optional()
  })
  .strict()

export const statsRangeSchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional()
})
