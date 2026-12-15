import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRelayUrl, DEFAULT_RELAY_TEMPLATE, isValidRelayTemplate } from '../src/lib/relay.ts'
import { rewritePlaylist, proxied } from '../worker/relay.js'

test('buildRelayUrl replaces the {url} placeholder with the encoded stream URL', () => {
  const stream = 'http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/index.m3u8'
  assert.equal(
    buildRelayUrl('https://relay.example.workers.dev/?url={url}', stream),
    'https://relay.example.workers.dev/?url=' + encodeURIComponent(stream)
  )
})

test('buildRelayUrl appends the encoded URL when the template has no placeholder', () => {
  const stream = 'http://a.test/live.m3u8'
  assert.equal(buildRelayUrl('https://relay.test/', stream), 'https://relay.test/?url=' + encodeURIComponent(stream))
  assert.equal(buildRelayUrl('https://relay.test/?url=', stream), 'https://relay.test/?url=' + encodeURIComponent(stream))
  assert.equal(buildRelayUrl('https://relay.test/?', stream), 'https://relay.test/?' + encodeURIComponent(stream))
  assert.equal(buildRelayUrl('', stream), '')
})

test('isValidRelayTemplate accepts https on https pages and rejects http there', () => {
  assert.equal(isValidRelayTemplate('https://relay.example/?url={url}', 'https:'), true)
  assert.equal(isValidRelayTemplate('http://relay.example/?url={url}', 'https:'), false)
  assert.equal(isValidRelayTemplate('http://localhost:8787/?url={url}', 'http:'), true)
  assert.equal(isValidRelayTemplate('not a url', 'https:'), false)
  assert.equal(isValidRelayTemplate('', 'https:'), false)
})

test('proxied encodes the target URL', () => {
  assert.equal(proxied('https://relay.test/', 'http://a.test/x.m3u8'), 'https://relay.test/?url=http%3A%2F%2Fa.test%2Fx.m3u8')
})

test('rewritePlaylist rewrites relative variant and segment URIs through the relay', () => {
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3020000,RESOLUTION=1920x1080\ntracks-v1a1/mono.ts.m3u8\n'
  const out = rewritePlaylist(master, 'http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/index.m3u8', 'https://relay.test/')
  const lines = out.split('\n')
  assert.equal(lines[0], '#EXTM3U')
  assert.equal(lines[1], '#EXT-X-STREAM-INF:BANDWIDTH=3020000,RESOLUTION=1920x1080')
  assert.equal(lines[2], 'https://relay.test/?url=' + encodeURIComponent('http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/tracks-v1a1/mono.ts.m3u8'))

  const media = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x1\n#EXT-X-MAP:URI="/init.mp4"\n#EXTINF:6.0,\nseg-001.ts\n#EXTINF:6.0,\nhttp://cdn2.test/abs/seg-002.ts?token=1\n'
  const mediaOut = rewritePlaylist(media, 'http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/tracks-v1a1/mono.ts.m3u8', 'https://relay.test/')
  const m = mediaOut.split('\n')
  assert.equal(m[1], '#EXT-X-KEY:METHOD=AES-128,URI="https://relay.test/?url=' + encodeURIComponent('http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/tracks-v1a1/key.bin') + '",IV=0x1')
  assert.equal(m[2], '#EXT-X-MAP:URI="https://relay.test/?url=' + encodeURIComponent('http://edge01.cdn.omxx.net/init.mp4') + '"')
  assert.equal(m[4], 'https://relay.test/?url=' + encodeURIComponent('http://edge01.cdn.omxx.net/live/ar/dz/xx/algerian_4kids/tracks-v1a1/seg-001.ts'))
  assert.equal(m[6], 'https://relay.test/?url=' + encodeURIComponent('http://cdn2.test/abs/seg-002.ts?token=1'))
})

test('the default relay template is a valid https relay URL', () => {
  assert.equal(isValidRelayTemplate(DEFAULT_RELAY_TEMPLATE, 'https:'), true)
  assert.equal(buildRelayUrl(DEFAULT_RELAY_TEMPLATE, 'http://a.test/live.m3u8'), 'https://www.shenouda.nl/iptv-relay/?url=http%3A%2F%2Fa.test%2Flive.m3u8')
})
