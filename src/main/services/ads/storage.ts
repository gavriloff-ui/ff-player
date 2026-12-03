import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'

function mediaRoot(folder: string): string {
  return join(app.getPath('userData'), folder)
}

export function getAdsDir(): string {
  const root = mediaRoot('ads')
  for (const sub of ['source', 'play', 'thumbs', 'tmp']) {
    mkdirSync(join(root, sub), { recursive: true })
  }
  return root
}

export function getRadioDir(): string {
  const root = mediaRoot('radio')
  mkdirSync(root, { recursive: true })
  return root
}

export function adPath(relative: string): string {
  return mediaPath(getAdsDir(), relative)
}

export function radioPath(relative: string): string {
  return mediaPath(getRadioDir(), relative)
}

function mediaPath(root: string, relative: string): string {
  const target = normalize(join(root, relative))

  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error('Invalid media path')
  }

  return target
}

function mediaUrl(relative: string): string {
  const segments = relative
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
  return `ffmedia://media/${segments.join('/')}`
}

export function adUrl(relative: string): string {
  return mediaUrl(relative)
}

/** URL for a file stored in the local radio folder (offline playback). */
export function radioUrl(relative: string): string {
  return mediaUrl(`radio/${relative}`)
}

export function mediaMime(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4'
    case '.webm':
      return 'video/webm'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.png':
      return 'image/png'
    case '.webp':
      return 'image/webp'
    case '.mp3':
      return 'audio/mpeg'
    case '.m4a':
    case '.aac':
      return 'audio/mp4'
    case '.ogg':
    case '.oga':
      return 'audio/ogg'
    case '.opus':
      return 'audio/ogg'
    case '.flac':
      return 'audio/flac'
    case '.wav':
      return 'audio/wav'
    default:
      return 'application/octet-stream'
  }
}
