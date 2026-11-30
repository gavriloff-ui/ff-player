// Stages Windows media binaries for cross-platform packaging.
//
// ffmpeg-static only downloads the binary for the host platform at install
// time, so a Windows package built on Linux/WSL would otherwise contain a
// Linux ffmpeg. ffprobe-static already ships binaries for every platform.
import { createWriteStream, copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = join(root, 'build', 'bin', 'ffmpeg-win32-x64.exe')
const ffmpegStaticDir = join(root, 'node_modules', 'ffmpeg-static')
const hostBinary = join(ffmpegStaticDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
const ffprobe = join(root, 'node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe')
const MIN_SIZE = 10 * 1024 * 1024

function log(message) {
  console.log(`[prepare-win-binaries] ${message}`)
}

function isUsable(path) {
  return existsSync(path) && statSync(path).size > MIN_SIZE
}

async function download(url, destination) {
  log(`downloading ${url}`)
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok || !response.body) {
    throw new Error(`download failed: ${response.status} ${response.statusText}`)
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination))
  chmodSync(destination, 0o755)
}

if (!existsSync(ffprobe)) {
  throw new Error(`Windows ffprobe is missing: ${ffprobe}. Run "npm install" first.`)
}

mkdirSync(dirname(output), { recursive: true })

if (isUsable(output)) {
  log(`using cached ${output}`)
} else if (process.platform === 'win32' && isUsable(hostBinary)) {
  copyFileSync(hostBinary, output)
  log(`copied ${hostBinary}`)
} else {
  const ffmpegStatic = JSON.parse(readFileSync(join(ffmpegStaticDir, 'package.json'), 'utf8'))
  const tag = ffmpegStatic['ffmpeg-static']['binary-release-tag']
  if (!tag) {
    throw new Error('ffmpeg-static package.json has no binary-release-tag')
  }
  await download(
    `https://github.com/eugeneware/ffmpeg-static/releases/download/${tag}/ffmpeg-win32-x64`,
    output
  )
}

if (!isUsable(output)) {
  throw new Error(`Windows ffmpeg is missing or truncated: ${output}`)
}

log(`ready: ${output}`)