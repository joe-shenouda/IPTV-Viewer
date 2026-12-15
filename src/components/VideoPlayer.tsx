import { useEffect, useRef } from 'react'
import Hls from 'hls.js'

const MSG_NATIVE = 'This stream could not be loaded. It may be offline, geo-blocked, or use a codec or DRM the browser cannot play.'
const MSG_CORS = 'Could not load this stream. The server may be offline, or it may not allow playback from a browser (CORS). Try another channel.'
const MSG_TIMEOUT = 'This stream is not responding (timeout). It may be offline or geo-blocked. Try another channel.'
const MSG_SEGMENTS = 'The stream started but its video segments could not be loaded (offline, geo-blocked or CORS). Try another channel.'
const MSG_MEDIA = 'This stream uses a codec or DRM the browser cannot play.'

/**
 * Plays streams in the browser.
 * - HLS (.m3u8): Browser engines with built-in HLS (Safari, newer Chromium) are tried first because
 *   media elements are not subject to CORS; if that fails, hls.js (MSE) is used as a fallback.
 * - Other files (mp4, ...): native <video>.
 * onError receives a human-readable explanation so the UI can stop "Connecting..." and say why.
 */
export function VideoPlayer(props: { src: string; onPlaying: () => void; onError: (message: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const { src, onPlaying, onError } = props

  useEffect(() => {
    const video = videoRef.current
    if (!video || !src) return
    let destroyed = false
    let hls: Hls | null = null
    let usingHls = false
    let retriedFragment = false
    const fail = (message: string) => {
      if (!destroyed) onError(message)
    }

    const isHls = /\.m3u8(\?|$)/i.test(src) || src.toLowerCase().includes('.m3u8')
    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl') !== ''

    video.pause()
    video.removeAttribute('src')
    video.load()

    const startHlsJs = (): boolean => {
      if (usingHls || !Hls.isSupported()) return false
      usingHls = true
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
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (hls && !destroyed) hls.loadSource(src)
      })
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (destroyed) return
        void video.play().catch(() => { /* NotAllowedError is guarded globally in main.tsx */ })
      })
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal || destroyed) return
        const details = String(data.details ?? '')
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (/manifest|levelLoad/i.test(details) && !/TimeOut/i.test(details)) {
            fail(MSG_CORS)
          } else if (/TimeOut/i.test(details)) {
            fail(MSG_TIMEOUT)
          } else if (!retriedFragment && hls) {
            retriedFragment = true
            hls.startLoad()
          } else {
            fail(MSG_SEGMENTS)
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (!retriedFragment && hls) {
            retriedFragment = true
            try {
              hls.recoverMediaError()
            } catch {
              fail(MSG_MEDIA)
            }
          } else {
            fail(MSG_MEDIA)
          }
        } else {
          fail('This stream could not be played in the browser.')
        }
      })
      hls.attachMedia(video)
      return true
    }

    let nativeLoaded: (() => void) | null = null
    let nativeError: (() => void) | null = null

    if (isHls && nativeHls) {
      // Built-in HLS first (no CORS restriction on media loads); fall back to hls.js when it fails.
      nativeLoaded = () => {
        if (!destroyed) void video.play().catch(() => { /* guarded globally */ })
      }
      nativeError = () => {
        if (destroyed || usingHls) return
        if (!startHlsJs()) {
          fail(nativeHls ? MSG_CORS : MSG_NATIVE)
        }
      }
      video.addEventListener('loadedmetadata', nativeLoaded)
      video.addEventListener('error', nativeError)
      video.src = src
      video.load()
    } else if (isHls) {
      if (!startHlsJs()) fail(MSG_NATIVE)
    } else {
      nativeLoaded = () => {
        if (!destroyed) void video.play().catch(() => { /* guarded globally */ })
      }
      nativeError = () => {
        if (destroyed || usingHls) return
        fail(MSG_NATIVE)
      }
      video.addEventListener('loadedmetadata', nativeLoaded)
      video.addEventListener('error', nativeError)
      video.src = src
      video.load()
    }

    return () => {
      destroyed = true
      if (nativeLoaded) video.removeEventListener('loadedmetadata', nativeLoaded)
      if (nativeError) video.removeEventListener('error', nativeError)
      if (hls) {
        hls.destroy()
        hls = null
      }
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [src, onPlaying, onError])

  return (
    <video
      ref={videoRef}
      controls
      playsInline
      className="h-full w-full bg-black"
      onPlaying={onPlaying}
    />
  )
}
