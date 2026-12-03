import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'

vi.mock('electron', () => {
  const base = process.env.TEMP || process.env.TMPDIR || '/tmp'
  const root = `${base}/ff-api-test-${process.pid}`
  return {
    app: {
      isPackaged: false,
      getVersion: () => '0.2.0-test',
      getPath: (name: string) => (name === 'logs' ? `${root}/logs` : root)
    }
  }
})

const TEST_BASE = process.env.TEMP || process.env.TMPDIR || '/tmp'
const TEST_ROOT = `${TEST_BASE}/ff-api-test-${process.pid}`

import type {
  AdAsset,
  AppSettings,
  CampaignWithRelations,
  Schedule,
  SystemEvent,
  UpdateStatus
} from '../../shared/types'
import { startApiServer } from './server'
import { closeDb, getDb, initDb } from '../services/db'
import { logSystemEvent } from '../services/ads/repository'
import { updateSettings } from '../services/settings'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

let server: FastifyInstance
let token = ''

function auth(): Record<string, string> {
  return { authorization: `Bearer ${token}` }
}

async function json<T>(response: { payload: string }): Promise<T> {
  return JSON.parse(response.payload) as T
}

beforeAll(async () => {
  rmSync(TEST_ROOT, { recursive: true, force: true })
  mkdirSync(TEST_ROOT, { recursive: true })

  initDb()
  updateSettings({ panelPort: 0 })

  server = await startApiServer()
  const setup = await server.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { login: 'admin', password: 'password123' }
  })
  expect(setup.statusCode).toBe(200)
  token = (await json<{ token: string }>(setup)).token
}, 60_000)

afterAll(async () => {
  await server?.close()
  closeDb()
  rmSync(TEST_ROOT, { recursive: true, force: true })
})

describe('advertising API', () => {
  it('reports initialization and rejects a second setup', async () => {
    const status = await server.inject({ method: 'GET', url: '/api/auth/status' })
    expect(status.statusCode).toBe(200)
    expect(await json<{ initialized: boolean }>(status)).toEqual({ initialized: true })

    const secondSetup = await server.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { login: 'another-admin', password: 'password123' }
    })
    expect(secondSetup.statusCode).toBe(409)
  })

  it('authenticates valid credentials and rejects invalid ones', async () => {
    const invalid = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { login: 'admin', password: 'wrong-password' }
    })
    expect(invalid.statusCode).toBe(401)

    const login = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { login: 'admin', password: 'password123' }
    })
    expect(login.statusCode).toBe(200)
    const result = await json<{ token: string; login: string }>(login)
    expect(result.login).toBe('admin')
    expect(result.token).toEqual(expect.any(String))

    const me = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${result.token}` }
    })
    expect(await json<{ login: string }>(me)).toEqual({ login: 'admin' })
  })

  it('invalidates previous tokens after a password change', async () => {
    const oldToken = token
    const changed = await server.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: { authorization: `Bearer ${oldToken}` },
      payload: { currentPassword: 'password123', newPassword: 'new-password123' }
    })
    expect(changed.statusCode).toBe(200)

    const result = await json<{ token: string; login: string }>(changed)
    expect(result.login).toBe('admin')
    expect(result.token).not.toBe(oldToken)

    const expired = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${oldToken}` }
    })
    expect(expired.statusCode).toBe(401)

    const oldCredentials = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { login: 'admin', password: 'password123' }
    })
    expect(oldCredentials.statusCode).toBe(401)

    const newCredentials = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { login: 'admin', password: 'new-password123' }
    })
    expect(newCredentials.statusCode).toBe(200)

    const active = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${result.token}` }
    })
    expect(active.statusCode).toBe(200)

    token = result.token
  })

  it('protects player controls and validates player commands', async () => {
    const unauthorized = await server.inject({ method: 'GET', url: '/api/player/state' })
    expect(unauthorized.statusCode).toBe(401)

    const invalid = await server.inject({
      method: 'POST',
      url: '/api/player/command',
      headers: auth(),
      payload: { type: 'volume', volume: 2 }
    })
    expect(invalid.statusCode).toBe(400)

    const missingChannel = await server.inject({
      method: 'POST',
      url: '/api/player/command',
      headers: auth(),
      payload: {
        type: 'channel',
        channelId: 'missing',
        channelName: 'Missing',
        channelUrl: 'https://example.test/live.m3u8'
      }
    })
    expect(missingChannel.statusCode).toBe(404)
  })

  it('manages channels and accepts a command for an existing channel', async () => {
    const invalid = await server.inject({
      method: 'POST',
      url: '/api/channels',
      headers: auth(),
      payload: { name: '', url: 'not-a-url' }
    })
    expect(invalid.statusCode).toBe(400)

    const created = await server.inject({
      method: 'POST',
      url: '/api/channels',
      headers: auth(),
      payload: { name: 'Новости', url: 'https://example.test/news.m3u8' }
    })
    expect(created.statusCode).toBe(201)
    const channel = await json<{ id: string; enabled: boolean }>(created)
    expect(channel.enabled).toBe(true)

    const command = await server.inject({
      method: 'POST',
      url: '/api/player/command',
      headers: auth(),
      payload: {
        type: 'channel',
        channelId: channel.id,
        channelName: 'Новости',
        channelUrl: 'https://example.test/news.m3u8'
      }
    })
    expect(command.statusCode).toBe(200)

    const settings = await server.inject({ method: 'GET', url: '/api/settings', headers: auth() })
    expect((await json<{ lastChannelId: string | null }>(settings)).lastChannelId).toBe(channel.id)

    const restoreCommand = await server.inject({
      method: 'POST',
      url: '/api/player/command',
      headers: auth(),
      payload: { type: 'restore' }
    })
    expect(restoreCommand.statusCode).toBe(200)

    const updated = await server.inject({
      method: 'PUT',
      url: `/api/channels/${channel.id}`,
      headers: auth(),
      payload: { enabled: false }
    })
    expect(updated.statusCode).toBe(200)
    expect((await json<{ enabled: boolean }>(updated)).enabled).toBe(false)

    const missingCheck = await server.inject({
      method: 'POST',
      url: '/api/channels/missing/check',
      headers: auth()
    })
    expect(missingCheck.statusCode).toBe(404)

    const disabledRestore = await server.inject({
      method: 'POST',
      url: '/api/player/command',
      headers: auth(),
      payload: { type: 'restore' }
    })
    expect(disabledRestore.statusCode).toBe(409)

    const deleted = await server.inject({
      method: 'DELETE',
      url: `/api/channels/${channel.id}`,
      headers: auth()
    })
    expect(deleted.statusCode).toBe(200)

    const afterDelete = await server.inject({
      method: 'GET',
      url: '/api/settings',
      headers: auth()
    })
    expect((await json<{ lastChannelId: string | null }>(afterDelete)).lastChannelId).toBeNull()
  })

  it('checks channel availability from the server side', async () => {
    const streamServer = createServer((_request, response) => {
      response.statusCode = 200
      response.end('ok')
    })
    await new Promise<void>((resolve) => streamServer.listen(0, '127.0.0.1', resolve))
    const address = streamServer.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0

    try {
      const created = await server.inject({
        method: 'POST',
        url: '/api/channels',
        headers: auth(),
        payload: {
          name: 'Локальный',
          url: `http://127.0.0.1:${port}/live.m3u8`,
          logo: 'https://example.test/logo.png'
        }
      })
      expect(created.statusCode).toBe(201)
      const channel = await json<{ id: string; logo: string | null }>(created)
      expect(channel.logo).toBe('https://example.test/logo.png')

      const checked = await server.inject({
        method: 'POST',
        url: `/api/channels/${channel.id}/check`,
        headers: auth()
      })
      expect(checked.statusCode).toBe(200)
      const result = await json<{ online: boolean; status: number }>(checked)
      expect(result.online).toBe(true)
      expect(result.status).toBe(200)

      const storedChecks = await server.inject({
        method: 'GET',
        url: '/api/channels/checks',
        headers: auth()
      })
      expect(storedChecks.statusCode).toBe(200)
      expect((await json<Record<string, { online: boolean }>>(storedChecks))[channel.id]?.online).toBe(
        true
      )
    } finally {
      await new Promise<void>((resolve, reject) =>
        streamServer.close((error) => (error ? reject(error) : resolve()))
      )
    }
  })

  it('imports unique valid channels from an M3U playlist', async () => {
    const playlist = `#EXTM3U
#EXTINF:-1 tvg-logo="https://example.test/logo.png",Первый канал
https://example.test/first.m3u8
#EXTINF:-1,Второй канал
https://example.test/second.m3u8
#EXTINF:-1,Некорректный
rtmp://example.test/unsupported
`
    const first = await server.inject({
      method: 'POST',
      url: '/api/channels/import',
      headers: auth(),
      payload: { content: playlist }
    })
    expect(first.statusCode).toBe(200)
    expect(await json(first)).toEqual({ imported: 2, skipped: 0, invalid: 1 })

    const second = await server.inject({
      method: 'POST',
      url: '/api/channels/import',
      headers: auth(),
      payload: { content: playlist }
    })
    expect(await json(second)).toEqual({ imported: 0, skipped: 2, invalid: 1 })
  })

  it('requires authentication', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/ads' })
    expect(response.statusCode).toBe(401)
  })

  it('uploads an image and converts it to a video asset', async () => {
    const boundary = '----fftest'
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="promo.png"\r\nContent-Type: image/png\r\n\r\n`
      ),
      PNG,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ])

    const response = await server.inject({
      method: 'POST',
      url: '/api/ads/upload?name=Test%20Promo&durationSec=1',
      headers: {
        ...auth(),
        'content-type': `multipart/form-data; boundary=${boundary}`
      },
      payload
    })

    expect(response.statusCode).toBe(201)
    const asset = await json<AdAsset>(response)
    expect(asset.kind).toBe('image')
    expect(asset.durationMs).toBe(1000)
    expect(existsSync(`${TEST_ROOT}/ads/${asset.playFile}`)).toBe(true)
    expect(existsSync(`${TEST_ROOT}/ads/${asset.thumb}`)).toBe(true)

    const list = await server.inject({ method: 'GET', url: '/api/ads', headers: auth() })
    expect((await json<AdAsset[]>(list)).length).toBe(1)
  }, 60_000)

  it('creates and updates schedules and campaigns', async () => {
    const scheduleResponse = await server.inject({
      method: 'POST',
      url: '/api/schedules',
      headers: auth(),
      payload: {
        name: 'Каждый час',
        kind: 'ad_interval',
        config: { everyMinutes: 60, anchor: 'playback' }
      }
    })
    expect(scheduleResponse.statusCode).toBe(201)
    const schedule = await json<Schedule>(scheduleResponse)

    const assets = await json<AdAsset[]>(
      await server.inject({ method: 'GET', url: '/api/ads', headers: auth() })
    )

    const campaignResponse = await server.inject({
      method: 'POST',
      url: '/api/campaigns',
      headers: auth(),
      payload: {
        name: 'Тестовая кампания',
        assetId: assets[0]?.id,
        scheduleId: schedule.id,
        priority: 1,
        weight: 2,
        daysMask: 127
      }
    })
    expect(campaignResponse.statusCode).toBe(201)

    const campaigns = await json<CampaignWithRelations[]>(
      await server.inject({ method: 'GET', url: '/api/campaigns', headers: auth() })
    )
    expect(campaigns).toHaveLength(1)
    expect(campaigns[0]?.asset.name).toBe('Test Promo')
    expect(campaigns[0]?.schedule?.name).toBe('Каждый час')

    const updated = await server.inject({
      method: 'PUT',
      url: `/api/campaigns/${campaigns[0]?.id}`,
      headers: auth(),
      payload: { priority: 10 }
    })
    expect(updated.statusCode).toBe(200)
    expect((await json<{ priority: number }>(updated)).priority).toBe(10)

    const invalid = await server.inject({
      method: 'POST',
      url: '/api/schedules',
      headers: auth(),
      payload: { name: 'Плохое', kind: 'ad_interval', config: {} }
    })
    expect(invalid.statusCode).toBe(400)
  })

  it('stores night-mode settings', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: auth(),
      payload: { screenBlank: true, monitorPower: true }
    })
    expect(response.statusCode).toBe(200)

    const settings = await json<AppSettings>(response)
    expect(settings.screenBlank).toBe(true)
    expect(settings.monitorPower).toBe(true)

    const reset = await server.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: auth(),
      payload: { screenBlank: false, monitorPower: false }
    })
    expect(reset.statusCode).toBe(200)
  })

  it('records manual screen state', async () => {
    const blank = await server.inject({
      method: 'POST',
      url: '/api/screen/blank',
      headers: auth()
    })
    expect(blank.statusCode).toBe(200)

    const health = await json<{ player: { screenBlank: boolean } }>(
      await server.inject({ method: 'GET', url: '/api/health', headers: auth() })
    )
    expect(health.player.screenBlank).toBe(true)

    await server.inject({ method: 'POST', url: '/api/screen/wake', headers: auth() })
    const awake = await json<{ player: { screenBlank: boolean } }>(
      await server.inject({ method: 'GET', url: '/api/health', headers: auth() })
    )
    expect(awake.player.screenBlank).toBe(false)
  })

  it('aggregates statistics by ad', async () => {
    const assets = await json<AdAsset[]>(
      await server.inject({ method: 'GET', url: '/api/ads', headers: auth() })
    )
    const asset = assets[0]
    expect(asset).toBeTruthy()

    getDb()
      .prepare(
        'INSERT INTO ad_plays (id, campaign_id, asset_id, channel_id, started_at, ended_at, watched_ms, completed, trigger) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        'play-1',
        null,
        asset?.id,
        null,
        new Date().toISOString(),
        new Date().toISOString(),
        1000,
        1,
        'manual'
      )

    const stats = await json<Array<{ assetId: string; plays: number; completed: number }>>(
      await server.inject({ method: 'GET', url: '/api/stats/ads', headers: auth() })
    )
    expect(stats[0]?.assetId).toBe(asset?.id)
    expect(stats[0]?.plays).toBe(1)
    expect(stats[0]?.completed).toBe(1)

    const csv = await server.inject({
      method: 'GET',
      url: '/api/stats/export.csv',
      headers: auth()
    })
    expect(csv.statusCode).toBe(200)
    expect(csv.headers['content-type']).toContain('text/csv')
    expect(csv.payload).toContain('started_at')

    const daily = await json<Array<{ date: string; plays: number; completed: number }>>(
      await server.inject({ method: 'GET', url: '/api/stats/daily', headers: auth() })
    )
    expect(daily.reduce((sum, point) => sum + point.plays, 0)).toBe(1)
    expect(daily.every((point) => /^\d{4}-\d{2}-\d{2}$/.test(point.date))).toBe(true)
  })

  it('serves the built admin panel when it exists', async () => {
    if (!existsSync(join(process.cwd(), 'out/renderer/admin/index.html'))) {
      return
    }

    const index = await server.inject({ method: 'GET', url: '/admin/index.html' })
    expect(index.statusCode).toBe(200)
    expect(index.headers['content-type']).toContain('text/html')

    const match = /src="\.\.\/assets\/([^"]+)"/.exec(index.payload)
    expect(match).toBeTruthy()

    const asset = await server.inject({ method: 'GET', url: `/assets/${match?.[1]}` })
    expect(asset.statusCode).toBe(200)
  })

  it('returns system events for the dashboard log', async () => {
    logSystemEvent('warn', 'test_event', 'Тестовое событие', { reason: 'unit-test' })

    const response = await server.inject({
      method: 'GET',
      url: '/api/logs?limit=10',
      headers: auth()
    })
    expect(response.statusCode).toBe(200)

    const events = await json<SystemEvent[]>(response)
    expect(events[0]?.code).toBe('test_event')
    expect(events[0]?.level).toBe('warn')
    expect(events[0]?.meta).toEqual({ reason: 'unit-test' })

    const unauthorized = await server.inject({ method: 'GET', url: '/api/logs' })
    expect(unauthorized.statusCode).toBe(401)
  })

  it('reports updater status and refuses install when nothing is ready', async () => {
    const status = await server.inject({
      method: 'GET',
      url: '/api/update',
      headers: auth()
    })
    expect(status.statusCode).toBe(200)
    expect((await json<UpdateStatus>(status)).state).toBe('idle')

    const check = await server.inject({
      method: 'POST',
      url: '/api/update/check',
      headers: auth()
    })
    expect(check.statusCode).toBe(200)

    const afterCheck = await server.inject({
      method: 'GET',
      url: '/api/update',
      headers: auth()
    })
    expect((await json<UpdateStatus>(afterCheck)).state).toBe('disabled')

    const install = await server.inject({
      method: 'POST',
      url: '/api/update/install',
      headers: auth()
    })
    expect(install.statusCode).toBe(409)
  })

  it('deletes the asset and its campaigns', async () => {
    const assets = await json<AdAsset[]>(
      await server.inject({ method: 'GET', url: '/api/ads', headers: auth() })
    )
    const response = await server.inject({
      method: 'DELETE',
      url: `/api/ads/${assets[0]?.id}`,
      headers: auth()
    })
    expect(response.statusCode).toBe(200)

    const campaigns = await json<CampaignWithRelations[]>(
      await server.inject({ method: 'GET', url: '/api/campaigns', headers: auth() })
    )
    expect(campaigns).toHaveLength(0)
  })
})
