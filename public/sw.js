const CACHE = 'iptv-viewer-v2'
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll(CORE)
      try {
        const res = await fetch('./index.html', { cache: 'reload' })
        const html = await res.text()
        const refs = Array.from(html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)).map((m) => m[1])
        const assets = Array.from(new Set(refs)).filter((u) => !CORE.includes(u) && !u.startsWith('./manifest'))
        if (assets.length > 0) await cache.addAll(assets)
      } catch {
        // Pre-caching hashed assets is best effort; runtime caching still fills the cache while online.
      }
    })().then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy))
          return response
        })
        .catch(() => caches.match('./index.html'))
    )
    return
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy))
        }
        return response
      }).catch(() => caches.match('./index.html'))
    })
  )
})
