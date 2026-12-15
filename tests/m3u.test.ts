import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseM3U } from '../src/lib/m3u.ts'

test('parses channels from a CRLF playlist with logos', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-logo="https://example.com/a.png",Alpha TV',
    'https://example.com/alpha.m3u8',
    '#EXTINF:-1,bravo',
    'https://example.com/bravo.m3u8',
  ].join('\r\n')
  const channels = parseM3U(m3u)
  assert.equal(channels.length, 2)
  assert.deepEqual(channels[0], { name: 'Alpha TV', url: 'https://example.com/alpha.m3u8', icon: 'https://example.com/a.png' })
  assert.deepEqual(channels[1], { name: 'bravo', url: 'https://example.com/bravo.m3u8' })
})

test('skips comments, blank lines and entries without name or URL', () => {
  const m3u = '#EXTM3U\n\nhttps://example.com/orphan.m3u8\n#EXTINF:-1,Only a name\n# a comment\n#EXTINF:-1,Good\n\nhttps://example.com/good.m3u8\n'
  const channels = parseM3U(m3u)
  assert.equal(channels.length, 1)
  assert.equal(channels[0].name, 'Good')
})

test('handles a UTF-8 BOM and trimmed whitespace', () => {
  const m3u = '\uFEFF#EXTM3U\n  #EXTINF:-1 ,  Spaced Name  \n  https://example.com/stream.m3u8  \n'
  const channels = parseM3U(m3u)
  assert.equal(channels.length, 1)
  assert.equal(channels[0].name, 'Spaced Name')
  assert.equal(channels[0].url, 'https://example.com/stream.m3u8')
})

test('extracts http URLs and tvg-logo with mixed case attribute', () => {
  const m3u = '#EXTM3U\n#EXTINF:-1 TVG-LOGO="http://cdn.example.com/x.png" group-title="News",News One\nhttp://203.0.113.5:8080/live/1.ts\n'
  const channels = parseM3U(m3u)
  assert.deepEqual(channels[0], { name: 'News One', url: 'http://203.0.113.5:8080/live/1.ts', icon: 'http://cdn.example.com/x.png' })
})

test('empty input returns an empty array', () => {
  assert.deepEqual(parseM3U(''), [])
  assert.deepEqual(parseM3U('#EXTM3U'), [])
})
