import { useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'

const MSG_NATIVE = 'This stream could not be loaded. It may be offline, geo-blocked, or use a codec or DRM the browser cannot play.'
const MSG_CORS = 'Could not load this stream. The server may be offline, or it may not allow playback from a browser (CORS). Try another channel.'
const MSG_TIMEOUT = 'This stream is not responding (timeout). It may be offline or geo-blocked. Try another channel.'
const MSG_SEGMENTS = 'The stream started but its video segments could not be loaded (offline, geo-blocked or CORS). Try another channel.'
const MSG_MEDIA = 'This channel uses an audio or video codec that browsers cannot play (for example MPEG-2 audio or HEVC), or DRM the browser cannot handle. Try another channel or open the stream URL in VLC.'

function normalizeStreamUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export interface StreamStats {
  resolution: string
  bitrateKbps: number
  bufferSec: number
  droppedFrames: number
  engine: 'hls.js' | 'native'
}

export interface QualityLevel {
  index: number
  label: string
}

export function VideoPlayer(props: {
  src: string
  onPlaying: () => void
  onError: (message: string) => void
  forcedMuted?: boolean
  compact?: boolean
  showStatsDefault?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const hlsRef = useRef<Hls | null>(null)
  const [muted, setMuted] = useState(Boolean(props.forcedMuted))
  const [pipActive, setPipActive] = useState(false)
  const [showStats, setShowStats] = useState(Boolean(props.showStatsDefault))
  const [levels, setLevels] = useState<QualityLevel[]>([])
  const [selectedLevel, setSelectedLevel] = useState<number>(-1)
  const [stats, setStats] = useState<StreamStats>({
    resolution: '--',
    bitrateKbps: 0,
    bufferSec: 0,
    droppedFrames: 0,
    engine: 'native'
  })
  const onPlayingRef = useRef(props.onPlaying)
  const onErrorRef = useRef(props.onError)
  const { src, forcedMuted, compact } = props

  useEffect(() => { onPlayingRef.current = props.onPlaying }, [props.onPlaying])
  useEffect(() => { onErrorRef.current = props.onError }, [props.onError])

  useEffect(() => {
    if (forcedMuted === undefined) return
    const video = videoRef.current
    if (video) video.muted = forcedMuted
    setMuted(forcedMuted)
  }, [forcedMuted])

  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  const toggleFullscreen = () => {
    const el = containerRef.current
    if (!el) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void el.requestFullscreen().catch(() => { /* fullscreen not allowed */ })
    }
  }

  const togglePip = async () => {
    const video = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null
    if (!video) return
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture()
        setPipActive(false)
      } else if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture()
        setPipActive(true)
      }
    } catch {
      setPipActive(false)
    }
  }

  const changeQuality = (levelIdx: number) => {
    setSelectedLevel(levelIdx)
    if (hlsRef.current) hlsRef.current.currentLevel = levelIdx
  }

  useEffect(() => {
    if (!showStats) return
    const timer = window.setInterval(() => {
      const video = videoRef.current
      if (!video) return
      const res = video.videoWidth > 0 ? `${video.videoWidth}×${video.videoHeight}` : '--'
      let bufferSec = 0
      if (video.buffered && video.buffered.length > 0) {
        bufferSec = Math.max(0, video.buffered.end(video.buffered.length - 1) - video.currentTime)
      }
      const q = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null
      const hls = hlsRef.current
      let bitrateKbps = 0
      if (hls && hls.levels && hls.levels.length > 0) {
        const lvl = hls.levels[hls.currentLevel >= 0 ? hls.currentLevel : 0]
        if (lvl && lvl.bitrate) bitrateKbps = Math.round(lvl.bitrate / 1000)
      }
      setStats({
        resolution: res,
        bitrateKbps,
        bufferSec: Number(bufferSec.toFixed(1)),
        droppedFrames: q ? q.droppedVideoFrames : 0,
        engine: hls ? 'hls.js' : 'native'
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [showStats])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !src) return
    let destroyed = false
    let hls: Hls | null = null
    let retriedFragment = false
    let watchdog: number | null = null
    let nativeHandlers: { loaded?: () => void; error?: () => void; playing?: () => void } = {}
    let hlsNativeFallbackUsed = false
    let mediaResetCount = 0
    const safeSrc = normalizeStreamUrl(src)
    if (!safeSrc) {
      onErrorRef.current(MSG_NATIVE)
      return
    }
    if (forcedMuted !== undefined) video.muted = forcedMuted
    setLevels([])
    setSelectedLevel(-1)

    const fail = (message: string) => { if (!destroyed) onErrorRef.current(message) }
    const clearWatchdog = () => { if (watchdog !== null) { window.clearTimeout(watchdog); watchdog = null } }
    const cleanupHls = () => {
      if (hls) {
        try { hls.destroy() } catch { /* ignore */ }
        hls = null
      }
      hlsRef.current = null
    }
    const removeNativeHandlers = () => {
      if (nativeHandlers.loaded) video.removeEventListener('loadedmetadata', nativeHandlers.loaded)
      if (nativeHandlers.error) video.removeEventListener('error', nativeHandlers.error)
      if (nativeHandlers.playing) video.removeEventListener('playing', nativeHandlers.playing)
      nativeHandlers = {}
    }
    const resetVideo = () => {
      video.pause()
      video.removeAttribute('src')
      video.load()
    }

    const isHls = /\.m3u8(\?|$)/i.test(src) || src.toLowerCase().includes('.m3u8')
    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== ''

    resetVideo()

    const startNative = (isHlsStream: boolean) => {
      removeNativeHandlers()
      nativeHandlers.loaded = () => {
        clearWatchdog()
        if (!destroyed) void video.play().catch(() => { /* guarded globally */ })
      }
      nativeHandlers.playing = () => clearWatchdog()
      nativeHandlers.error = () => {
        clearWatchdog()
        if (destroyed) return
        fail(isHlsStream ? MSG_CORS : MSG_NATIVE)
      }
      video.addEventListener('loadedmetadata', nativeHandlers.loaded)
      video.addEventListener('playing', nativeHandlers.playing)
      video.addEventListener('error', nativeHandlers.error)
      video.src = safeSrc
      video.load()
      if (isHlsStream) {
        watchdog = window.setTimeout(() => {
          if (destroyed) return
          if (video.readyState < 2) fail(MSG_TIMEOUT)
        }, 8000)
      }
    }

    const startHlsJs = (): boolean => {
      if (!Hls.isSupported()) return false
      hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        manifestLoadingTimeOut: 12000,
        manifestLoadingMaxRetry: 1,
        levelLoadingTimeOut: 12000,
        levelLoadingMaxRetry: 1,
        fragLoadingTimeOut: 15000,
        fragLoadingMaxRetry: 2
      })
      hlsRef.current = hls
      const fallbackToNative = (message: string) => {
        if (hlsNativeFallbackUsed) { fail(message); return }
        hlsNativeFallbackUsed = true
        cleanupHls()
        if (nativeHls) { resetVideo(); startNative(true) }
        else fail(message)
      }
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (hls && !destroyed) hls.loadSource(safeSrc)
      })
      hls.on(Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        if (destroyed) return
        if (data && Array.isArray(data.levels) && data.levels.length > 1) {
          setLevels(data.levels.map((lvl, idx) => ({
            index: idx,
            label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`
          })))
        }
        void video.play().catch(() => { /* guarded globally */ })
      })
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (destroyed) return
        const details = String(data.details ?? '')
        if (!data.fatal) {
          if (details === 'mediaSourceRequiresReset' || details === 'bufferAppendError') {
            mediaResetCount += 1
            if (mediaResetCount >= 4) fail(MSG_MEDIA)
          }
          return
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (/manifest|levelLoad/i.test(details) && !/TimeOut/i.test(details)) fallbackToNative(MSG_CORS)
          else if (/TimeOut/i.test(details)) fallbackToNative(MSG_TIMEOUT)
          else if (!retriedFragment && hls) { retriedFragment = true; hls.startLoad() }
          else fallbackToNative(MSG_SEGMENTS)
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (!retriedFragment && hls) {
            retriedFragment = true
            try { hls.recoverMediaError() } catch { fallbackToNative(MSG_MEDIA) }
          } else fallbackToNative(MSG_MEDIA)
        } else {
          fallbackToNative('This stream could not be played in the browser.')
        }
      })
      hls.attachMedia(video)
      return true
    }

    if (isHls) {
      if (!startHlsJs()) {
        if (nativeHls) startNative(true)
        else fail(MSG_NATIVE)
      }
    } else {
      startNative(false)
    }

    return () => {
      destroyed = true
      clearWatchdog()
      removeNativeHandlers()
      cleanupHls()
      resetVideo()
    }
  }, [src, forcedMuted])

  return (
    <div ref={containerRef} className="relative h-full w-full bg-black">
      <video
        ref={videoRef}
        controls={!compact}
        playsInline
        muted={muted}
        className="h-full w-full bg-black"
        onPlaying={() => onPlayingRef.current()}
      />
      {showStats && (
        <div className="pointer-events-none absolute left-3 bottom-14 z-20 rounded-lg bg-black/80 px-3 py-2 font-mono text-[11px] text-emerald-300 ring-1 ring-emerald-400/30">
          <div>Engine: {stats.engine} · Res: {stats.resolution}</div>
          <div>Bitrate: {stats.bitrateKbps > 0 ? `${(stats.bitrateKbps / 1000).toFixed(2)} Mbps` : 'auto'} · Buffer: {stats.bufferSec}s</div>
          <div>Dropped frames: {stats.droppedFrames}</div>
        </div>
      )}
      {!compact && (
        <div className="absolute right-3 top-3 z-10 flex flex-wrap items-center gap-2">
          {levels.length > 1 && (
            <select
              aria-label="Stream quality"
              value={selectedLevel}
              onChange={(e) => changeQuality(Number(e.target.value))}
              className="rounded-lg bg-black/75 px-2 py-1.5 text-xs font-medium text-white ring-1 ring-white/20 outline-none"
            >
              <option value={-1}>Auto quality</option>
              {levels.map((l) => (
                <option key={l.index} value={l.index}>{l.label}</option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowStats((v) => !v)}
            aria-pressed={showStats}
            title="Toggle stream telemetry HUD"
            className={'rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 ring-white/15 ' + (showStats ? 'bg-emerald-600/80 text-white' : 'bg-black/65 text-white hover:bg-black/85')}
          >
            Stats
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute stream' : 'Mute stream'}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
          >
            {muted ? 'Unmute' : 'Mute'}
          </button>
          {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
            <button
              type="button"
              onClick={() => { void togglePip() }}
              aria-label={pipActive ? 'Exit picture-in-picture' : 'Picture-in-picture'}
              title="Picture-in-picture (P)"
              className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
            >
              {pipActive ? 'Exit PiP' : 'PiP'}
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle full screen"
            title="Full screen (F)"
            className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
          >
            Full screen
          </button>
        </div>
      )}
    </div>
  )
}
