import type { FastifyPluginAsync } from 'fastify'
import { changePasswordSchema, credentialsSchema } from '../../../shared/schemas'
import type { AuthStatus, LoginResult } from '../../../shared/types'
import {
  countUsers,
  createUser,
  findUserById,
  issueToken,
  updatePassword,
  verifyUser
} from '../../services/auth'
import { requireAuth } from '../guards'

interface Attempt {
  count: number
  blockedUntil: number
}

const attempts = new Map<string, Attempt>()
const MAX_ATTEMPTS = 5
const BLOCK_MS = 5 * 60_000

function isBlocked(key: string): boolean {
  const attempt = attempts.get(key)
  if (!attempt) {
    return false
  }
  if (attempt.blockedUntil > Date.now()) {
    return true
  }
  attempts.delete(key)
  return false
}

function registerFailure(key: string): void {
  const attempt = attempts.get(key) ?? { count: 0, blockedUntil: 0 }
  attempt.count += 1
  if (attempt.count >= MAX_ATTEMPTS) {
    attempt.blockedUntil = Date.now() + BLOCK_MS
  }
  attempts.set(key, attempt)
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/api/auth/status', async (): Promise<AuthStatus> => {
    return { initialized: countUsers() > 0 }
  })

  fastify.post('/api/auth/setup', async (request, reply) => {
    if (countUsers() > 0) {
      return reply.code(409).send({ error: 'already_initialized' })
    }

    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation', issues: parsed.error.issues })
    }

    const user = createUser(parsed.data.login, parsed.data.password)
    const result: LoginResult = { token: issueToken(user), login: user.login }
    return result
  })

  fastify.post('/api/auth/login', async (request, reply) => {
    const key = request.ip
    if (isBlocked(key)) {
      return reply.code(429).send({ error: 'too_many_attempts' })
    }

    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation' })
    }

    const user = verifyUser(parsed.data.login, parsed.data.password)
    if (!user) {
      registerFailure(key)
      return reply.code(401).send({ error: 'invalid_credentials' })
    }

    attempts.delete(key)
    const result: LoginResult = { token: issueToken(user), login: user.login }
    return result
  })

  fastify.get(
    '/api/auth/me',
    { preHandler: requireAuth },
    async (request) => ({ login: request.user?.login ?? null })
  )

  fastify.post(
    '/api/auth/change-password',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = changePasswordSchema.safeParse(request.body)
      if (!parsed.success) {
        return reply.code(400).send({ error: 'validation' })
      }

      const user = request.user
      if (!user || !verifyUser(user.login, parsed.data.currentPassword)) {
        return reply.code(401).send({ error: 'invalid_credentials' })
      }

      updatePassword(user.id, parsed.data.newPassword)
      const updatedUser = findUserById(user.id)
      if (!updatedUser) {
        return reply.code(404).send({ error: 'user_not_found' })
      }
      return { token: issueToken(updatedUser), login: updatedUser.login }
    }
  )
}
