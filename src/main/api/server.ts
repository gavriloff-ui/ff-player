import Fastify, { type FastifyInstance } from 'fastify'
import fastifyCors from '@fastify/cors'
import fastifyMultipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import fastifyWebsocket from '@fastify/websocket'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { PlayerState } from '../../shared/types'
import { verifyToken } from '../services/auth'
import { logger } from '../services/logger'
import { getPlayerState, subscribePlayerState } from '../services/playerBridge'
import { getSettings } from '../services/settings'
import { authRoutes } from './routes/auth'
import { channelRoutes } from './routes/channels'
import { healthRoutes } from './routes/health'
import { playerRoutes } from './routes/player'
import { settingsRoutes } from './routes/settings'
import { statsRoutes } from './routes/stats'

interface WsClient {
  readyState: number
  send(data: string): void
  on(event: 'close', listener: () => void): void
  close(code?: number, reason?: string): void
}

export async function startApiServer(): Promise<FastifyInstance> {
  const settings = getSettings()
  const server = Fastify({ logger: false, bodyLimit: 1024 * 1024 })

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
  await server.register(playerRoutes)
  await server.register(settingsRoutes)
  await server.register(statsRoutes)

  server.get('/ws', { websocket: true }, (socket, request) => {
    const client = socket as unknown as WsClient
    const url = new URL(request.url, 'http://localhost')
    const token = url.searchParams.get('token')
    const payload = token ? verifyToken(token) : null

    if (!payload) {
      client.close(1008, 'unauthorized')
      return
    }

    const send = (state: PlayerState): void => {
      if (client.readyState === 1) {
        client.send(JSON.stringify({ type: 'state', payload: state }))
      }
    }

    send(getPlayerState())
    const unsubscribe = subscribePlayerState(send)
    const heartbeat = setInterval(() => send(getPlayerState()), 5000)

    client.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  const adminRoot = join(__dirname, '../renderer/admin')
  if (process.env.ELECTRON_RENDERER_URL) {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    server.get('/', async (_request, reply) => reply.redirect(`${devUrl}/admin/index.html`))
  } else if (existsSync(join(adminRoot, 'index.html'))) {
    await server.register(fastifyStatic, { root: adminRoot })

    server.setNotFoundHandler((request, reply) => {
      const url = request.raw.url ?? '/'
      if (url.startsWith('/api/') || url.startsWith('/ws')) {
        return reply.code(404).send({ error: 'not_found' })
      }
      return reply.sendFile('index.html')
    })
  }

  await server.listen({ port: settings.panelPort, host: '0.0.0.0' })
  logger().info({ port: settings.panelPort, packaged: app.isPackaged }, 'control panel started')

  return server
}
