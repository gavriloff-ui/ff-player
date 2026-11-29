import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { getDb } from './db'
import { getSecret, setSecret } from './settings'

export interface UserRow {
  id: string
  login: string
  password_hash: string
  created_at: string
  updated_at: string
}

export interface TokenPayload {
  sub: string
  login: string
}

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':')
  if (!saltHex || !hashHex) {
    return false
  }

  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function countUsers(): number {
  const row = getDb().prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  return row.count
}

export function createUser(login: string, password: string): UserRow {
  const now = new Date().toISOString()
  const user: UserRow = {
    id: randomBytes(16).toString('hex'),
    login,
    password_hash: hashPassword(password),
    created_at: now,
    updated_at: now
  }

  getDb()
    .prepare('INSERT INTO users (id, login, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, user.login, user.password_hash, user.created_at, user.updated_at)

  return user
}

export function findUserByLogin(login: string): UserRow | null {
  const row = getDb().prepare('SELECT * FROM users WHERE login = ?').get(login) as UserRow | undefined
  return row ?? null
}

export function findUserById(id: string): UserRow | null {
  const row = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
  return row ?? null
}

export function verifyUser(login: string, password: string): UserRow | null {
  const user = findUserByLogin(login)
  if (!user) {
    return null
  }
  return verifyPassword(password, user.password_hash) ? user : null
}

export function updatePassword(userId: string, password: string): void {
  getDb()
    .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .run(hashPassword(password), new Date().toISOString(), userId)
}

function getJwtSecret(): string {
  let secret = getSecret('authSecret')
  if (!secret) {
    secret = randomBytes(32).toString('hex')
    setSecret('authSecret', secret)
  }
  return secret
}

export function issueToken(user: UserRow): string {
  return jwt.sign({ sub: user.id, login: user.login }, getJwtSecret(), { expiresIn: '12h' })
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const payload = jwt.verify(token, getJwtSecret())
    if (typeof payload === 'string' || !payload.sub || typeof payload.login !== 'string') {
      return null
    }
    return { sub: String(payload.sub), login: payload.login }
  } catch {
    return null
  }
}
