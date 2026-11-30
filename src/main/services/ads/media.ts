import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import ffmpegPath from 'ffmpeg-static'
import ffprobe from 'ffprobe-static'

const execFileAsync = promisify(execFile)

/** Binaries are unpacked from app.asar, so their real path must point to app.asar.unpacked. */
function executablePath(binary: string | null): string {
  if (!binary) {
    throw new Error('media_binary_missing')
  }
  return app.isPackaged ? binary.replace('app.asar', 'app.asar.unpacked') : binary
}

export interface ProbeResult {
  durationMs: number
  width: number | null
  height: number | null
  videoCodec: string | null
  audioCodec: string | null
  formatName: string
}

interface ProbeStream {
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  duration?: string
}

interface ProbeData {
  streams?: ProbeStream[]
  format?: {
    duration?: string
    format_name?: string
  }
}

function ffmpegBinary(): string {
  // Windows packages stage ffmpeg.exe as an extra resource (see
  // scripts/prepare-win-binaries.mjs); this also makes Windows builds made on
  // Linux/WSL work, where ffmpeg-static contains a Linux binary.
  if (process.platform === 'win32' && app.isPackaged) {
    const bundled = join(process.resourcesPath, 'ffmpeg.exe')
    if (existsSync(bundled)) {
      return bundled
    }
  }
  return executablePath(ffmpegPath)
}

async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync(ffmpegBinary(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    maxBuffer: 32 * 1024 * 1024
  })
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(
    executablePath(ffprobe.path),
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { maxBuffer: 16 * 1024 * 1024 }
  )

  const data = JSON.parse(stdout) as ProbeData
  const video = data.streams?.find((stream) => stream.codec_type === 'video')
  const audio = data.streams?.find((stream) => stream.codec_type === 'audio')
  const durationSec =
    [data.format?.duration, video?.duration]
      .map((value) => Number(value))
      .find((value) => Number.isFinite(value) && value > 0) ?? 0

  return {
    durationMs: durationSec > 0 ? Math.round(durationSec * 1000) : 0,
    width: video?.width ?? null,
    height: video?.height ?? null,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    formatName: data.format?.format_name ?? ''
  }
}

export function isBrowserCompatible(probe: ProbeResult): boolean {
  const container = probe.formatName.toLowerCase()
  const containerOk = container.includes('mp4') || container.includes('mov')
  const audioOk = probe.audioCodec === null || probe.audioCodec === 'aac'
  return probe.videoCodec === 'h264' && audioOk && containerOk
}

export async function convertImageToVideo(
  source: string,
  output: string,
  durationSec: number
): Promise<void> {
  await runFfmpeg([
    '-loop',
    '1',
    '-i',
    source,
    '-t',
    String(durationSec),
    '-vf',
    'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p',
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-an',
    '-movflags',
    '+faststart',
    output
  ])
}

export async function transcodeVideo(
  source: string,
  output: string,
  hasAudio: boolean
): Promise<void> {
  await runFfmpeg([
    '-i',
    source,
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-movflags',
    '+faststart',
    output
  ])
}

export async function makeThumbnail(source: string, output: string, atSec: number): Promise<void> {
  await runFfmpeg([
    '-ss',
    String(Math.max(0, atSec)),
    '-i',
    source,
    '-frames:v',
    '1',
    '-vf',
    'scale=480:-2',
    '-q:v',
    '4',
    output
  ])
}
