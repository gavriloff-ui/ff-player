import { useCallback, useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'
import type { AdPlayback, AppSettings, PlayerCommand, PlayerState } from '@shared/types'

const initialState: PlayerState = {
  channelId: null,
  channelName: null,
  channelUrl: null,
  channelLogo: null,
  playing: false,
  muted: false,
  volume: 0.8,
  adPlaying: false,
  screenBlank: false,
  startedAt: null,
  channelChecks: {},
  updatedAt: new Date().toISOString()
}

export default function App() {
  const [state, setState] = useState<PlayerState>(initialState)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [clock, setClock] = useState(() => new Date())
  const [ad, setAd] = useState<AdPlayback | null>(null)
  const [panelUrls, setPanelUrls] = useState<string[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const lastChannelRef = useRef<{
    channelId: string
    channelName: string
    channelUrl: string
  } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const adVideoRef = useRef<HTMLVideoElement>(null)
  const radioRef = useRef<HTMLAudioElement>(null)
  const radioHlsRef = useRef<Hls | null>(null)
  const adRef = useRef<AdPlayback | null>(null)
  const adStartedRef = useRef(0)
  const stateRef = useRef(state)
  stateRef.current = state
  const progressRef = useRef({ time: 0, at: Date.now() })
  const restoredRef = useRef(false)
  // Mirrors of settings used inside audio sync, which runs from callbacks.
  const radioDuringAdsRef = useRef(false)
  const radioEnabledRef = useRef(false)

  const syncAudio = useCallback(() => {
    const radio = radioRef.current
    const video = videoRef.current
    const radioOn = Boolean(radio?.src) && radioEnabledRef.current
    const onAir = radioOn && !stateRef.current.screenBlank
    const radioActive = onAir && (!adRef.current || radioDuringAdsRef.current)
    if (video) video.muted = onAir || stateRef.current.muted
    if (radio) {
      radio.volume = stateRef.current.volume
      if (radioActive) void radio.play().catch(() => undefined)
      else radio.pause()
    }
  }, [])

  const setRadio = useCallback((url: string | null, enabled: boolean) => {
    const radio = radioRef.current
    if (!radio) return
    radioHlsRef.current?.destroy()
    radioHlsRef.current = null
    radio.pause()
    radio.removeAttribute('src')
    if (enabled && url) {
      if (Hls.isSupported() && /\.m3u8(?:$|[?#])/i.test(url)) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true })
        radioHlsRef.current = hls
        hls.loadSource(url)
        hls.attachMedia(radio)
      } else {
        radio.src = url
        radio.load()
      }
    }
    syncAudio()
  }, [syncAudio])

  useEffect(() => {
    void window.api.getState().then(setState)
    void window.api.getSettings().then((loaded) => {
      setSettings(loaded)
      radioDuringAdsRef.current = loaded.radioDuringAds
      radioEnabledRef.current = loaded.radioEnabled
      setRadio(loaded.radioUrl, loaded.radioEnabled)
    })
    return () => radioHlsRef.current?.destroy()
  }, [setRadio])

  // The panel is open on another device, so settings can change while the
  // player runs: pick up the radio flags without restarting anything.
  useEffect(() => {
    function reload(): void {
      void window.api
        .getSettings()
        .then((loaded) => {
          setSettings(loaded)
          radioDuringAdsRef.current = loaded.radioDuringAds
          if (loaded.radioEnabled !== radioEnabledRef.current) {
            radioEnabledRef.current = loaded.radioEnabled
            setRadio(loaded.radioUrl, loaded.radioEnabled)
            return
          }
          if (loaded.radioDuringAds && adRef.current) {
            // Resume the radio if an ad is on air right now.
            syncAudio()
          }
        })
        .catch(() => undefined)
    }

    function onVisibility(): void {
      if (document.visibilityState === 'visible') reload()
    }

    const timer = setInterval(reload, 15_000)
    window.addEventListener('focus', reload)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', reload)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [setRadio, syncAudio])

  useEffect(() => {
    if (state.channelUrl) return
    let cancelled = false
    void window.api
      .getPanelInfo()
      .then((info) => {
        if (!cancelled) setPanelUrls(info.urls)
      })
      .catch(() => {
        if (!cancelled) setPanelUrls([])
      })
    return () => {
      cancelled = true
    }
  }, [state.channelUrl])

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  // Watchdog: restart HLS when the live picture stops advancing for too long.
  useEffect(() => {
    const timer = setInterval(() => {
      const video = videoRef.current
      const current = stateRef.current
      const now = Date.now()

      if (!video || !current.channelUrl || current.screenBlank || !current.playing) {
        progressRef.current = { time: video?.currentTime ?? 0, at: now }
        return
      }

      if (video.currentTime !== progressRef.current.time) {
        progressRef.current = { time: video.currentTime, at: now }
        return
      }

      if (now - progressRef.current.at > 45_000) {
        progressRef.current = { time: video.currentTime, at: now }
        setError('Поток остановился. Перезапуск через 2 секунды…')
        setReloadKey((value) => value + 1)
      }
    }, 5000)

    return () => clearInterval(timer)
  }, [])

  const apply = useCallback((patch: Partial<PlayerState>) => {
    setState((previous) => ({ ...previous, ...patch, updatedAt: new Date().toISOString() }))
    void window.api.reportState(patch)
  }, [])

  const finishAd = useCallback(
    (type: 'ended' | 'error' | 'stopped', message?: string) => {
      const current = adRef.current
      if (!current) {
        return
      }

      const watchedMs = Math.max(0, Date.now() - adStartedRef.current)
      adRef.current = null
      setAd(null)

      const adVideo = adVideoRef.current
      if (adVideo) {
        adVideo.pause()
        adVideo.removeAttribute('src')
        adVideo.load()
      }

      syncAudio()

      apply({ adPlaying: false })
      void window.api.reportAdEvent({
        type,
        campaignId: current.campaignId,
        assetId: current.assetId,
        watchedMs,
        message
      })
    },
    [apply]
  )

  const playAd = useCallback(
    (playback: AdPlayback) => {
      const video = adVideoRef.current
      if (!video) {
        return
      }

      adRef.current = playback
      adStartedRef.current = Date.now()
      setAd(playback)

      if (video.getAttribute('src') !== playback.url) {
        video.src = playback.url
      }
      video.volume = videoRef.current?.volume ?? 0.8
      video.muted = stateRef.current.screenBlank

      if (videoRef.current) {
        videoRef.current.muted = true
      }

      // The radio keeps playing when the setting allows it; syncAudio owns
      // the actual play/pause decision.
      if (!radioDuringAdsRef.current) {
        radioRef.current?.pause()
      }

      apply({ adPlaying: true })
      void video.play().catch(() => finishAd('error', 'autoplay_blocked'))
    },
    [apply, finishAd]
  )

  useEffect(() => {
    function handleCommand(command: PlayerCommand): void {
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
          if (adRef.current) {
            finishAd('stopped')
          }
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
            channelLogo: null,
            startedAt: null
          })
          break
        case 'volume':
          if (video) {
            video.volume = command.volume
          }
          apply({ volume: command.volume })
          if (radioRef.current) radioRef.current.volume = command.volume
          break
        case 'channel':
          if (adRef.current) {
            finishAd('stopped')
          }
          lastChannelRef.current = {
            channelId: command.channelId,
            channelName: command.channelName,
            channelUrl: command.channelUrl
          }
          void window.api.rememberChannel(command.channelId)
          apply({
            channelId: command.channelId,
            channelName: command.channelName,
            channelUrl: command.channelUrl,
            channelLogo: command.channelLogo ?? null,
            playing: true,
            startedAt: new Date().toISOString()
          })
          break
        case 'ad-prepare': {
          const adVideo = adVideoRef.current
          if (adVideo && adVideo.getAttribute('src') !== command.ad.url) {
            adVideo.src = command.ad.url
            adVideo.load()
          }
          break
        }
        case 'ad-play':
          playAd(command.ad)
          break
        case 'ad-stop':
          finishAd('stopped')
          break
        case 'screen':
          apply({ screenBlank: command.blank })
          setTimeout(syncAudio, 0)
          break
        case 'radio':
          setRadio(command.url, command.enabled)
          break
      }
    }

    function onBridgeCommand(event: Event): void {
      const detail = (event as CustomEvent<PlayerCommand>).detail
      if (detail) handleCommand(detail)
    }

    const unsubscribe = window.api.onCommand(handleCommand)
    window.addEventListener('ff-player:command', onBridgeCommand)
    return () => {
      unsubscribe()
      window.removeEventListener('ff-player:command', onBridgeCommand)
    }
  }, [apply, finishAd, playAd, setRadio, syncAudio])

  // Reopen the channel that was on air before the last restart. Both the
  // settings (toggle + remembered id) and the tracked player state arrive
  // asynchronously, so this waits for them.
  useEffect(() => {
    if (!settings || restoredRef.current || stateRef.current.channelUrl) return
    if (!settings.restoreChannel || !settings.lastChannelId) return

    let cancelled = false
    void window.api
      .getRestoreChannel()
      .then((channel) => {
        if (cancelled || !channel || stateRef.current.channelUrl) return
        restoredRef.current = true
        lastChannelRef.current = {
          channelId: channel.id,
          channelName: channel.name,
          channelUrl: channel.url
        }
        void window.api.rememberChannel(channel.id)
        apply({
          channelId: channel.id,
          channelName: channel.name,
          channelUrl: channel.url,
          channelLogo: channel.logo,
          playing: true,
          startedAt: new Date().toISOString()
        })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [settings, apply])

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

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = state.screenBlank || adRef.current !== null ? true : state.muted
    }
    if (adVideoRef.current) {
      adVideoRef.current.muted = state.screenBlank
    }
    syncAudio()
  }, [state.screenBlank, state.muted, syncAudio])

  return (
    <div className="player">
      <video ref={videoRef} className="player__video" muted={state.muted} playsInline />
      <audio ref={radioRef} preload="none" />

      <video
        ref={adVideoRef}
        className={`player__ad-video${ad ? ' player__ad-video--visible' : ''}`}
        preload="auto"
        playsInline
        onEnded={() => finishAd('ended')}
        onError={() => {
          if (adRef.current) {
            finishAd('error', 'media_error')
          }
        }}
      />

      {!state.channelUrl && (
        <div className="player__empty">
          <div className="player__logo">FF Player</div>
          <p>Канал не выбран</p>
          <p className="player__hint">
            Откройте панель управления с телефона или компьютера в этой сети:
          </p>
          {panelUrls.length > 0 ? (
            <div className="player__urls">
              {panelUrls.map((url) => (
                <p key={url} className="player__url">
                  {url}
                </p>
              ))}
            </div>
          ) : (
            <p className="player__url">http://&lt;IP-экрана&gt;:7575</p>
          )}
        </div>
      )}

      {error && <div className="player__error">{error}</div>}

      {state.adPlaying && <div className="player__ad">Реклама</div>}

      {state.screenBlank && <div className="player__blank" />}

      <div className="player__hud">
        <span className="player__channel">
          {state.channelLogo && (
            <img
              key={state.channelLogo}
              src={state.channelLogo}
              alt=""
              className="player__channel-logo"
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
          )}
          <span>{state.channelName ?? 'FF Player'}</span>
        </span>
        <span className="player__clock">{clock.toLocaleTimeString('ru-RU')}</span>
      </div>
    </div>
  )
}
