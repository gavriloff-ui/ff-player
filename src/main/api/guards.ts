import type { FastifyReply, FastifyRequest } from 'fastify'
import { verifyToken } from '../services/auth'

export interface AuthedUser {
  id: string
  login: string
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthedUser
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = request.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined
  const payload = token ? verifyToken(token) : null

  if (!payload) {
    await reply.code(401).send({ error: 'unauthorized' })
    return
  }

  request.user = { id: payload.sub, login: payload.login }
}
