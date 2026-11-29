import { useCallback, useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'
import type { PlayerCommand, PlayerState } from '@shared/types'

const initialState: PlayerState = {
  channelId: null,
  channelName: null,
  channelUrl: null,
  playing: false,
  muted: false,
  volume: 0.8,
  adPlaying: false,
  startedAt: null,
  updatedAt: new Date().toISOString()
}

export default function App() {
  const [state, setState] = useState<PlayerState>(initialState)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [clock, setClock] = useState(() => new Date())
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    void window.api.getState().then(setState)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const apply = useCallback((patch: Partial<PlayerState>) => {
    setState((previous) => ({ ...previous, ...patch, updatedAt: new Date().toISOString() }))
    void window.api.reportState(patch)
  }, [])

  useEffect(() => {
    return window.api.onCommand((command: PlayerCommand) => {
      const video = videoRef.current

      switch (command.type) {
        case 'play':
          void video?.play().catch(() => undefined)
          apply({ playing: true })
          break
        case 'pause':
          video?.pause()
          apply({ playing: false })
          break
        case 'stop':
          video?.pause()
          if (video) {
            video.removeAttribute('src')
            video.load()
          }
          apply({
            playing: false,
            channelId: null,
            channelName: null,
            channelUrl: null,
            startedAt: null
          })
          break
        case 'volume':
          if (video) {
            video.volume = command.volume
          }
          apply({ volume: command.volume })
          break
        case 'channel':
          apply({
            channelId: command.channelId,
            channelName: command.channelName,
            channelUrl: command.channelUrl,
            playing: true,
            startedAt: new Date().toISOString()
          })
          break
      }
    })
  }, [apply])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !state.channelUrl) {
      return
    }

    setError(null)
    let hls: Hls | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    const startPlayback = (): void => {
      void video.play().catch(() => undefined)
    }

    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: true, backBufferLength: 30 })
      hls.loadSource(state.channelUrl)
      hls.attachMedia(video)
      hls.on(Hls.Events.MANIFEST_PARSED, startPlayback)
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) {
          return
        }
        setError('Ошибка потока. Переподключение через 5 секунд…')
        apply({ playing: false })
        retryTimer = setTimeout(() => setReloadKey((value) => value + 1), 5000)
      })
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = state.channelUrl
      video.addEventListener('loadedmetadata', startPlayback, { once: true })
    } else {
      setError('Этот формат HLS не поддерживается')
    }

    return () => {
      if (retryTimer) {
        clearTimeout(retryTimer)
      }
      hls?.destroy()
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [state.channelUrl, reloadKey, apply])

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = state.volume
    }
  }, [state.volume])

  return (
    <div className="player">
      <video ref={videoRef} className="player__video" muted={state.muted} playsInline />

      {!state.channelUrl && (
        <div className="player__empty">
          <div className="player__logo">FF Player</div>
          <p>Канал не выбран</p>
          <p className="player__hint">
            Откройте панель управления: http://&lt;ip-экрана&gt;:7575
          </p>
        </div>
      )}

      {error && <div className="player__error">{error}</div>}

      {state.adPlaying && <div className="player__ad">Реклама</div>}

      <div className="player__hud">
        <span className="player__channel">{state.channelName ?? 'FF Player'}</span>
        <span className="player__clock">{clock.toLocaleTimeString('ru-RU')}</span>
      </div>
    </div>
  )
}
