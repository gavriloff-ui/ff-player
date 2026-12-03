import Fastify, { type FastifyInstance } from 'fastify'
import fastifyCors from '@fastify/cors'
import fastifyMultipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PlayerState } from '../../shared/types'
import { getAdsDir } from '../services/ads/storage'
import { verifyToken } from '../services/auth'
import { logger } from '../services/logger'
import { getPlayerState, subscribePlayerState } from '../services/playerBridge'
import { getSettings } from '../services/settings'
import { adRoutes } from './routes/ads'
import { authRoutes } from './routes/auth'
import { campaignRoutes } from './routes/campaigns'
import { channelRoutes } from './routes/channels'
import { healthRoutes } from './routes/health'
import { logRoutes } from './routes/logs'
import { mailRoutes } from './routes/mail'
import { playerRoutes } from './routes/player'
import { radioRoutes } from './routes/radio'
import { scheduleRoutes } from './routes/schedules'
import { screenRoutes } from './routes/screen'
import { settingsRoutes } from './routes/settings'
import { statsRoutes } from './routes/stats'
import { updateRoutes } from './routes/update'

interface WsClient {
  readyState: number
  send(data: string): void
  on(event: 'close', listener: () => void): void
  close(code?: number, reason?: string): void
}

export async function startApiServer(): Promise<FastifyInstance> {
  const settings = getSettings()
  const server = Fastify({ logger: false, bodyLimit: 5 * 1024 * 1024 })

  await server.register(fastifyMultipart, {
    limits: { fileSize: 2 * 1024 * 1024 * 1024 }
  })
  await server.register(fastifyWebsocket)

  if (process.env.ELECTRON_RENDERER_URL) {
    await server.register(fastifyCors, { origin: true })
  }

  await server.register(healthRoutes)
  await server.register(authRoutes)
  await server.register(channelRoutes)
  await server.register(radioRoutes)
  await server.register(playerRoutes)
  await server.register(settingsRoutes)
  await server.register(statsRoutes)
  await server.register(adRoutes)
  await server.register(campaignRoutes)
  await server.register(scheduleRoutes)
  await server.register(screenRoutes)
  await server.register(logRoutes)
  await server.register(mailRoutes)
  await server.register(updateRoutes)

  server.get('/ws', { websocket: true }, (socket, request) => {
    const client = socket as unknown as WsClient
    const url = new URL(request.url, 'http://localhost')
    const token = url.searchParams.get('token')
    const payload = token ? verifyToken(token) : null

    if (!token || !payload) {
      client.close(1008, 'unauthorized')
      return
    }

    const sessionToken = token

    const send = (state: PlayerState): void => {
      if (client.readyState === 1) {
        client.send(JSON.stringify({ type: 'state', payload: state }))
      }
    }

    send(getPlayerState())
    const unsubscribe = subscribePlayerState(send)
    const heartbeat = setInterval(() => {
      if (!verifyToken(sessionToken)) {
        client.close(1008, 'session_expired')
        return
      }
      send(getPlayerState())
    }, 5000)

    client.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  await server.register(fastifyStatic, {
    root: getAdsDir(),
    prefix: '/media/ads/'
  })

  const rendererCandidates = [
    join(__dirname, '../renderer'),
    join(process.cwd(), 'out/renderer')
  ]
  const rendererRoot = rendererCandidates.find((dir) =>
    existsSync(join(dir, 'admin/index.html'))
  )
  const adminRoot = rendererRoot ? join(rendererRoot, 'admin') : null

  if (process.env.ELECTRON_RENDERER_URL) {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    server.get('/', async (_request, reply) => reply.redirect(`${devUrl}/admin/index.html`))
  } else if (rendererRoot && adminRoot) {
    await server.register(fastifyStatic, {
      root: rendererRoot,
      index: false,
      decorateReply: false
    })

    server.get('/', async (_request, reply) => reply.redirect('/admin/index.html'))

    server.setNotFoundHandler(async (request, reply) => {
      const url = request.raw.url ?? '/'
      if (url.startsWith('/api/') || url.startsWith('/ws') || url.startsWith('/assets/') || url.startsWith('/media/')) {
        return reply.code(404).send({ error: 'not_found' })
      }

      const html = await readFile(join(adminRoot, 'index.html'), 'utf8')
      return reply.type('text/html').send(html)
    })
  }

  await server.listen({ port: settings.panelPort, host: '0.0.0.0' })
  logger().info({ port: settings.panelPort, packaged: app.isPackaged }, 'control panel started')

  return server
}
