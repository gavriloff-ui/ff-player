import pino from 'pino'
import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

let instance: pino.Logger | null = null

export function logger(): pino.Logger {
  if (!instance) {
    const logDir = app.getPath('logs')
    mkdirSync(logDir, { recursive: true })

    instance = pino(
      { level: 'info' },
      pino.multistream([
        { level: 'info', stream: process.stdout },
        { level: 'info', stream: pino.destination(join(logDir, 'ff-player.log')) }
      ])
    )
  }

  return instance
}
