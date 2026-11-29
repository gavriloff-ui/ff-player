import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyPluginAsync } from 'fastify'
import { adPlayNowSchema, adRenameSchema } from '../../../shared/schemas'
import { adEngine } from '../../services/ads/engine'
import {
  extensionForUpload,
  IngestError,
  ingestUploadedAd,
  removeAssetFiles
} from '../../services/ads/ingest'
import {
  deleteAssetRow,
  getAsset,
  listAssets,
  renameAsset
} from '../../services/ads/repository'
import { getAdsDir } from '../../services/ads/storage'
import { requireAuth } from '../guards'

export const adRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', requireAuth)

  fastify.get('/api/ads', async () => listAssets())

  fastify.post('/api/ads/upload', async (request, reply) => {
    const data = await request.file()
    if (!data) {
      return reply.code(400).send({ error: 'file_required' })
    }

    const query = request.query as { name?: string; durationSec?: string }
    const extension = extensionForUpload(data.filename, data.mimetype)
    const tempPath = join(getAdsDir(), 'tmp', `${randomUUID()}${extension}`)

    try {
      await pipeline(data.file, createWriteStream(tempPath))
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send({ error: 'file_too_large' })
      }
      throw error
    }

    if (data.file.truncated) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      return reply.code(413).send({ error: 'file_too_large' })
    }

    try {
      const asset = await ingestUploadedAd({
        tempPath,
        originalName: data.filename,
        mime: data.mimetype,
        name: query.name,
        durationSec: query.durationSec ? Number(query.durationSec) : undefined
      })

      adEngine.invalidate()
      return reply.code(201).send(asset)
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)

      if (error instanceof IngestError) {
        return reply.code(400).send({ error: error.code })
      }

      request.log.error(error)
      return reply.code(500).send({ error: 'ingest_failed' })
    }
  })

  fastify.put('/api/ads/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const parsed = adRenameSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation' })
    }

    const asset = renameAsset(id, parsed.data.name)
    if (!asset) {
      return reply.code(404).send({ error: 'asset_not_found' })
    }
    return asset
  })

  fastify.delete('/api/ads/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const asset = getAsset(id)
    if (!asset) {
      return reply.code(404).send({ error: 'asset_not_found' })
    }

    await removeAssetFiles(asset)
    deleteAssetRow(id)
    adEngine.invalidate()
    return { ok: true }
  })

  fastify.post('/api/ads/play-now', async (request, reply) => {
    const parsed = adPlayNowSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'validation' })
    }

    const asset = getAsset(parsed.data.assetId)
    if (!asset) {
      return reply.code(404).send({ error: 'asset_not_found' })
    }

    const started = adEngine.playAsset(asset, 'manual', parsed.data.campaignId ?? null)
    if (!started) {
      return reply.code(409).send({ error: 'player_busy_or_idle' })
    }

    return { ok: true }
  })
}
