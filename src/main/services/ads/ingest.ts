import { randomUUID } from 'node:crypto'
import { rename, rm, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { AdAsset, AdAssetKind } from '../../../shared/types'
import {
  convertImageToVideo,
  isBrowserCompatible,
  makeThumbnail,
  probeMedia,
  transcodeVideo
} from './media'
import { insertAsset } from './repository'
import { adPath } from './storage'

const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv'])
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp'])

const MIME_EXTENSIONS: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
}

export class IngestError extends Error {
  constructor(public readonly code: string) {
    super(code)
    this.name = 'IngestError'
  }
}

export function extensionForUpload(filename: string, mime: string): string {
  const ext = extname(filename).toLowerCase()
  return ext || MIME_EXTENSIONS[mime] || ''
}

export async function ingestUploadedAd(input: {
  tempPath: string
  originalName: string
  mime: string
  name?: string
  durationSec?: number
}): Promise<AdAsset> {
  const ext = extensionForUpload(input.originalName, input.mime)
  const kind: AdAssetKind | null = IMAGE_EXTENSIONS.has(ext)
    ? 'image'
    : VIDEO_EXTENSIONS.has(ext)
      ? 'video'
      : null

  if (!kind) {
    throw new IngestError('unsupported_format')
  }

  const id = randomUUID()
  const sourceRel = `source/${id}${ext}`
  const sourceAbs = adPath(sourceRel)
  await rename(input.tempPath, sourceAbs)

  let playRel: string | null = null
  let thumbRel: string | null = null

  try {
    const probe = await probeMedia(sourceAbs)

    if (kind === 'video' && !probe.videoCodec) {
      throw new IngestError('no_video_stream')
    }

    const mp4Container = ext === '.mp4' || ext === '.m4v'
    let durationMs = probe.durationMs

    if (kind === 'image') {
      const requested = input.durationSec
      const seconds = Number.isFinite(requested)
        ? Math.min(3600, Math.max(1, Math.round(requested as number)))
        : 10
      durationMs = seconds * 1000
      playRel = `play/${id}.mp4`
      await convertImageToVideo(sourceAbs, adPath(playRel), seconds)
    } else if (mp4Container && isBrowserCompatible(probe)) {
      playRel = sourceRel
    } else {
      playRel = `play/${id}.mp4`
      await transcodeVideo(sourceAbs, adPath(playRel), probe.audioCodec !== null)
      const transcoded = await probeMedia(adPath(playRel))
      durationMs = transcoded.durationMs || durationMs
    }

    if (durationMs <= 0) {
      throw new IngestError('invalid_duration')
    }

    thumbRel = `thumbs/${id}.jpg`
    await makeThumbnail(adPath(playRel), adPath(thumbRel), Math.min(1, durationMs / 2000))

    const fileStat = await stat(sourceAbs)
    const fallbackName = basename(input.originalName, extname(input.originalName)) || 'Реклама'
    const name = (input.name?.trim() || fallbackName).slice(0, 120)

    const asset: AdAsset = {
      id,
      name,
      kind,
      sourceFile: sourceRel,
      playFile: playRel,
      mime: 'video/mp4',
      durationMs,
      width: probe.width,
      height: probe.height,
      sizeBytes: fileStat.size,
      thumb: thumbRel,
      createdAt: new Date().toISOString()
    }

    insertAsset(asset)
    return asset
  } catch (error) {
    await rm(sourceAbs, { force: true }).catch(() => undefined)
    if (playRel && playRel !== sourceRel) {
      await rm(adPath(playRel), { force: true }).catch(() => undefined)
    }
    if (thumbRel) {
      await rm(adPath(thumbRel), { force: true }).catch(() => undefined)
    }
    throw error
  }
}

export async function removeAssetFiles(asset: AdAsset): Promise<void> {
  const paths = new Set([asset.sourceFile, asset.playFile, asset.thumb].filter(Boolean) as string[])
  for (const relative of paths) {
    await rm(adPath(relative), { force: true }).catch(() => undefined)
  }
}
