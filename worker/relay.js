// Cloudflare Worker: HTTPS relay for http:// IPTV streams.
// Deploy:  npx wrangler@latest deploy worker/relay.js --name iptv-relay --compatibility-date 2026-01-01
// Use:     https://<your-worker>.<subdomain>.workers.dev/?url=<encodeURIComponent(streamUrl)>
//
// The worker validates target hosts (blocking private/loopback/reserved addresses across redirects),
// enforces CORS origin allowlisting, verifies media/HLS content types, and rewrites HLS playlists so
// every variant, key, init segment and media segment is requested through the worker over HTTPS.

const MAX_REDIRECTS = 5
const DEFAULT_ALLOWED_ORIGINS = [
  'https://joe-shenouda.github.io',
  'https://www.shenouda.nl',
  'https://shenouda.nl',
]

export function proxied(publicBase, targetUrl) {
  return publicBase + '?url=' + encodeURIComponent(targetUrl)
}

function resolveUrl(reference, base) {
  try {
    return new URL(reference, base).toString()
  } catch {
    return reference
  }
}

export function rewritePlaylist(text, playlistUrl, publicBase) {
  const lines = text.split(/\r?\n/)
  const out = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      out.push(line)
      continue
    }
    if (trimmed.startsWith('#')) {
      // Rewrite URI="..." attributes (EXT-X-KEY, EXT-X-MAP, EXT-X-MEDIA, EXT-X-I-FRAME-STREAM-INF, ...)
      out.push(line.replace(/URI="([^"]+)"/g, (match, uri) => 'URI="' + proxied(publicBase, resolveUrl(uri, playlistUrl)) + '"'))
    } else {
      out.push(proxied(publicBase, resolveUrl(trimmed, playlistUrl)))
    }
  }
  return out.join('\n')
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true // Multicast / reserved
  return false
}

export function isPrivateHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return true
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    return isPrivateIpv4(h)
  }
  // Numeric / hex / octal single-integer IPv4 obfuscation (e.g. 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) {
    return true
  }
  // IPv6 literal checks
  if (h.includes(':')) {
    if (h === '::' || h === '::1') return true
    if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe8') || h.startsWith('fe9') || h.startsWith('fea') || h.startsWith('feb') || h.startsWith('ff')) {
      return true
    }
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
    if (mapped) return isPrivateIpv4(mapped[1])
    const mappedHex = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i)
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16)
      const lo = parseInt(mappedHex[2], 16)
      return isPrivateIpv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
    }
  }
  return false
}

export function resolveAllowedOrigin(origin, allowedList = DEFAULT_ALLOWED_ORIGINS) {
  if (!origin) return ''
  const list = Array.isArray(allowedList)
    ? allowedList
    : String(allowedList || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (list.includes('*')) return '*'
  if (list.includes(origin)) return origin
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin
  return null
}

export function isAllowedMediaType(contentType, urlStr) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (!ct || ct.startsWith('video/') || ct.startsWith('audio/')) return true
  if (ct.includes('mpegurl') || ct === 'application/octet-stream' || ct === 'binary/octet-stream' || ct === 'application/mp2t') {
    return true
  }
  if (/\.(m3u8?|ts|m4s|mp4|aac|mp3|key)($|\?)/i.test(String(urlStr || ''))) return true
  return false
}

function corsHeaders(allowedOrigin) {
  const h = {
    'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    'access-control-allow-headers': 'Range, Accept, Content-Type',
    'access-control-expose-headers': 'content-type, content-length, content-range, accept-ranges',
  }
  if (allowedOrigin) {
    h['access-control-allow-origin'] = allowedOrigin
    if (allowedOrigin !== '*') h['vary'] = 'Origin'
  }
  return h
}

function textResponse(status, message, allowedOrigin = '') {
  return new Response(message, {
    status,
    headers: { ...corsHeaders(allowedOrigin), 'content-type': 'text/plain; charset=utf-8' },
  })
}

async function handle(request, env) {
  const originHeader = request.headers.get('origin') || ''
  const configured = env && env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS : DEFAULT_ALLOWED_ORIGINS
  const allowedOrigin = resolveAllowedOrigin(originHeader, configured)
  if (allowedOrigin === null) {
    return textResponse(403, 'Origin is not allowed by this relay')
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse(405, 'Method not allowed', allowedOrigin)
  }
  const requestUrl = new URL(request.url)
  const target = requestUrl.searchParams.get('url')
  if (!target) {
    return textResponse(400, 'Missing url parameter. Use /?url=<encoded stream URL>', allowedOrigin)
  }

  const headers = new Headers()
  headers.set('user-agent', 'Mozilla/5.0 (IPTV-Viewer relay)')
  headers.set('accept', '*/*')
  const range = request.headers.get('range')
  if (range) headers.set('range', range)

  let currentUrlStr = target
  let targetUrl
  let upstream
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      targetUrl = new URL(currentUrlStr)
    } catch {
      return textResponse(400, 'Invalid url parameter', allowedOrigin)
    }
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return textResponse(400, 'Only http:// and https:// URLs are allowed', allowedOrigin)
    }
    if (isPrivateHost(targetUrl.hostname)) {
      return textResponse(403, 'Private or loopback addresses are not allowed', allowedOrigin)
    }

    try {
      upstream = await fetch(targetUrl.toString(), {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        redirect: 'manual',
      })
    } catch (err) {
      return textResponse(502, 'Upstream request failed: ' + (err && err.message ? err.message : 'unknown error'), allowedOrigin)
    }

    if ([301, 302, 303, 307, 308].includes(upstream.status)) {
      const loc = upstream.headers.get('location')
      if (!loc) break
      if (hop === MAX_REDIRECTS) {
        return textResponse(502, 'Too many upstream redirects', allowedOrigin)
      }
      currentUrlStr = resolveUrl(loc, targetUrl.toString())
      continue
    }
    break
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase()
  const looksLikePlaylist = /mpegurl|application\/vnd\.apple\.mpegurl/.test(contentType) ||
    /\.m3u8?($|\?)/i.test(targetUrl.pathname + targetUrl.search)

  if (looksLikePlaylist && request.method !== 'HEAD') {
    const text = await upstream.text()
    if (text.trimStart().startsWith('#EXTM3U')) {
      const base = targetUrl.toString()
      const rewritten = rewritePlaylist(text, base, requestUrl.origin + requestUrl.pathname)
      return new Response(rewritten, {
        status: 200,
        headers: { ...corsHeaders(allowedOrigin), 'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-cache' },
      })
    }
    return new Response(text, {
      status: upstream.status,
      headers: { ...corsHeaders(allowedOrigin), 'content-type': contentType || 'text/plain; charset=utf-8' },
    })
  }

  if (!isAllowedMediaType(contentType, targetUrl.toString())) {
    return textResponse(415, 'Upstream response is not an allowed HLS playlist or media stream', allowedOrigin)
  }

  const outHeaders = new Headers(corsHeaders(allowedOrigin))
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'last-modified', 'etag']) {
    const value = upstream.headers.get(name)
    if (value) outHeaders.set(name, value)
  }
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders })
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env)
    } catch (err) {
      return textResponse(500, 'Relay error: ' + (err && err.message ? err.message : 'unknown error'))
    }
  },
}
