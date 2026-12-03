import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { adPath, mediaMime, radioPath } from './storage'

function body(stream: Readable): ReadableStream {
  return Readable.toWeb(stream) as unknown as ReadableStream
}

export function registerMediaProtocol(): void {
  protocol.handle('ffmedia', async (request) => {
    try {
      const url = new URL(request.url)
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      // Radio tracks live in their own folder; everything else is an ad asset.
      const filePath = relative.startsWith('radio/')
        ? radioPath(relative.slice('radio/'.length))
        : adPath(relative)
      const info = await stat(filePath)

      if (!info.isFile()) {
        return new Response('not found', { status: 404 })
      }

      const mime = mediaMime(filePath)
      const range = request.headers.get('range')

      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
        if (match) {
          let start = match[1] ? Number(match[1]) : 0
          let end = match[2] ? Number(match[2]) : info.size - 1

          if (!match[1] && match[2]) {
            const suffix = Number(match[2])
            start = Math.max(0, info.size - suffix)
            end = info.size - 1
          }

          if (start > end || start >= info.size) {
            return new Response(null, {
              status: 416,
              headers: { 'content-range': `bytes */${info.size}` }
            })
          }

          end = Math.min(end, info.size - 1)

          return new Response(body(createReadStream(filePath, { start, end })), {
            status: 206,
            headers: {
              'content-type': mime,
              'content-length': String(end - start + 1),
              'content-range': `bytes ${start}-${end}/${info.size}`,
              'accept-ranges': 'bytes',
              'cache-control': 'no-store'
            }
          })
        }
      }

      return new Response(body(createReadStream(filePath)), {
        headers: {
          'content-type': mime,
          'content-length': String(info.size),
          'accept-ranges': 'bytes',
          'cache-control': 'no-store'
        }
      })
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
}
