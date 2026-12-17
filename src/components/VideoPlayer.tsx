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

export function VideoPlayer(props: { src: string; onPlaying: () => void; onError: (message: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [muted, setMuted] = useState(false)
  const [pipActive, setPipActive] = useState(false)
  const onPlayingRef = useRef(props.onPlaying)
  const onErrorRef = useRef(props.onError)
  const { src } = props

  // Keep the latest callbacks in refs so the player is only re-created when the stream URL changes.
  useEffect(() => {
    onPlayingRef.current = props.onPlaying
  }, [props.onPlaying])
  useEffect(() => {
    onErrorRef.current = props.onError
  }, [props.onError])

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

    const fail = (message: string) => {
      if (!destroyed) onErrorRef.current(message)
    }
    const clearWatchdog = () => {
      if (watchdog !== null) {
        window.clearTimeout(watchdog)
        watchdog = null
      }
    }
    const cleanupHls = () => {
      if (hls) {
        try {
          hls.destroy()
        } catch {
          // ignore destroy errors
        }
        hls = null
      }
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
        if (!destroyed) void video.play().catch(() => { /* NotAllowedError is guarded globally in main.tsx */ })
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
        // Native HLS can hang without firing an error event (e.g. unsupported MPEG-TS); fail after 8 s.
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
      const fallbackToNative = (message: string) => {
        if (hlsNativeFallbackUsed) {
          fail(message)
          return
        }
        hlsNativeFallbackUsed = true
        cleanupHls()
        if (nativeHls) {
          resetVideo()
          startNative(true)
        } else {
          fail(message)
        }
      }
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (hls && !destroyed) hls.loadSource(safeSrc)
      })
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (destroyed) return
        void video.play().catch(() => { /* guarded globally */ })
      })
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (destroyed) return
        const details = String(data.details ?? '')
        if (!data.fatal) {
          // Chromium cannot decode some codecs (e.g. MPEG-2 audio); hls.js keeps resetting the MediaSource forever.
          if (details === 'mediaSourceRequiresReset' || details === 'bufferAppendError') {
            mediaResetCount += 1
            if (mediaResetCount >= 4) fail(MSG_MEDIA)
          }
          return
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (/manifest|levelLoad/i.test(details) && !/TimeOut/i.test(details)) {
            fallbackToNative(MSG_CORS)
          } else if (/TimeOut/i.test(details)) {
            fallbackToNative(MSG_TIMEOUT)
          } else if (!retriedFragment && hls) {
            retriedFragment = true
            hls.startLoad()
          } else {
            fallbackToNative(MSG_SEGMENTS)
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (!retriedFragment && hls) {
            retriedFragment = true
            try {
              hls.recoverMediaError()
            } catch {
              fallbackToNative(MSG_MEDIA)
            }
          } else {
            fallbackToNative(MSG_MEDIA)
          }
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
  }, [src])

  return (
    <div ref={containerRef} className="relative h-full w-full bg-black">
      <video
        ref={videoRef}
        controls
        playsInline
        className="h-full w-full bg-black"
        onPlaying={() => onPlayingRef.current()}
      />
      <div className="absolute right-3 top-3 z-10 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? 'Unmute stream' : 'Mute stream'}
          title={muted ? 'Unmute' : 'Mute'}
          className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
        >
          {muted ? 'Unmute' : 'Mute'}
        </button>
        {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
          <button
            type="button"
            onClick={() => { void togglePip() }}
            aria-label={pipActive ? 'Exit picture-in-picture' : 'Picture-in-picture'}
            title="Picture-in-picture"
            className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
          >
            {pipActive ? 'Exit PiP' : 'PiP'}
          </button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label="Toggle full screen"
          title="Full screen"
          className="rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
        >
          Full screen
        </button>
      </div>
    </div>
  )
}
