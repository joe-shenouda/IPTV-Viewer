// Cloudflare Worker: HTTPS relay for http:// IPTV streams.
// Deploy:  npx wrangler@latest deploy worker/relay.js --name iptv-relay --compatibility-date 2026-01-01
// Use:     https://<your-worker>.<subdomain>.workers.dev/?url=<encodeURIComponent(streamUrl)>
//
// The worker fetches the upstream playlist/segment, adds CORS headers and rewrites HLS playlists so
// every variant, key, init segment and media segment is requested through the worker over HTTPS.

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

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'content-type, content-length, content-range, accept-ranges',
}

function textResponse(status, message) {
  return new Response(message, { status, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' } })
}

async function handle(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return textResponse(405, 'Method not allowed')
  }
  const requestUrl = new URL(request.url)
  const target = requestUrl.searchParams.get('url')
  if (!target) {
    return textResponse(400, 'Missing url parameter. Use /?url=<encoded stream URL>')
  }
  let targetUrl
  try {
    targetUrl = new URL(target)
  } catch {
    return textResponse(400, 'Invalid url parameter')
  }
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return textResponse(400, 'Only http:// and https:// URLs are allowed')
  }

  const headers = new Headers()
  headers.set('user-agent', 'Mozilla/5.0 (IPTV-Viewer relay)')
  headers.set('accept', '*/*')
  const range = request.headers.get('range')
  if (range) headers.set('range', range)

  let upstream
  try {
    upstream = await fetch(targetUrl.toString(), {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
      redirect: 'follow',
    })
  } catch (err) {
    return textResponse(502, 'Upstream request failed: ' + (err && err.message ? err.message : 'unknown error'))
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase()
  const looksLikePlaylist = /mpegurl|application\/vnd\.apple\.mpegurl/.test(contentType) ||
    /\.m3u8?($|\?)/i.test(targetUrl.pathname + targetUrl.search)

  if (looksLikePlaylist && request.method !== 'HEAD') {
    const text = await upstream.text()
    if (text.trimStart().startsWith('#EXTM3U')) {
      const base = upstream.url || targetUrl.toString()
      const rewritten = rewritePlaylist(text, base, requestUrl.origin + requestUrl.pathname)
      return new Response(rewritten, {
        status: 200,
        headers: { ...CORS, 'content-type': 'application/vnd.apple.mpegurl', 'cache-control': 'no-cache' },
      })
    }
    return new Response(text, {
      status: upstream.status,
      headers: { ...CORS, 'content-type': contentType || 'text/plain; charset=utf-8' },
    })
  }

  const outHeaders = new Headers(CORS)
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'last-modified', 'etag']) {
    const value = upstream.headers.get(name)
    if (value) outHeaders.set(name, value)
  }
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders })
}

export default {
  async fetch(request) {
    try {
      return await handle(request)
    } catch (err) {
      return textResponse(500, 'Relay error: ' + (err && err.message ? err.message : 'unknown error'))
    }
  },
}
