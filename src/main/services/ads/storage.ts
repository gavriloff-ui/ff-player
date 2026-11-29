import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'

export function getAdsDir(): string {
  const root = join(app.getPath('userData'), 'ads')
  for (const sub of ['source', 'play', 'thumbs', 'tmp']) {
    mkdirSync(join(root, sub), { recursive: true })
  }
  return root
}

export function adPath(relative: string): string {
  const root = getAdsDir()
  const target = normalize(join(root, relative))

  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error('Invalid ad path')
  }

  return target
}

export function adUrl(relative: string): string {
  const segments = relative
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
  return `ffmedia://media/${segments.join('/')}`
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
    default:
      return 'application/octet-stream'
  }
}
