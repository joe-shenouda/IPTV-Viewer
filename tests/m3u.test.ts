import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseM3U, countryCodeFromTvgId, countryNameFromCode, channelGroupKey, groupChannels } from '../src/lib/m3u.ts'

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

test('extracts http URLs, tvg-logo, group-title and tvg-id with mixed case attributes', () => {
  const m3u = '#EXTM3U\n#EXTINF:-1 TVG-ID="NewsOne.us@SD" TVG-LOGO="http://cdn.example.com/x.png" GROUP-TITLE="News",News One\nhttp://203.0.113.5:8080/live/1.ts\n'
  const channels = parseM3U(m3u)
  assert.deepEqual(channels[0], {
    name: 'News One',
    url: 'http://203.0.113.5:8080/live/1.ts',
    icon: 'http://cdn.example.com/x.png',
    group: 'News',
    tvgId: 'NewsOne.us@SD',
  })
})

test('empty input returns an empty array', () => {
  assert.deepEqual(parseM3U(''), [])
  assert.deepEqual(parseM3U('#EXTM3U'), [])
})

test('country codes are read from tvg-id suffixes', () => {
  assert.equal(countryCodeFromTvgId('00sReplay.us@SD'), 'us')
  assert.equal(countryCodeFromTvgId('AMC.af'), 'af')
  assert.equal(countryCodeFromTvgId('NoCountryCode'), '')
  assert.equal(countryCodeFromTvgId('Bad.123@SD'), '')
  assert.equal(countryCodeFromTvgId(undefined), '')
  assert.equal(countryNameFromCode('nl'), 'Netherlands')
  assert.equal(countryNameFromCode('uk'), 'United Kingdom')
  assert.equal(countryNameFromCode(''), 'Other')
})

test('channelGroupKey maps channels for each picker mode', () => {
  const countryChannel = { name: 'A', url: 'u', group: 'Netherlands' }
  const movie = { name: 'M', url: 'u', group: 'Movies', tvgId: 'SomeMovie.fr@SD' }
  const movieNoCode = { name: 'N', url: 'u', group: 'Movies', tvgId: 'NoCode' }
  assert.equal(channelGroupKey(countryChannel, 'country'), 'Netherlands')
  assert.equal(channelGroupKey(countryChannel, 'language'), 'Netherlands')
  assert.equal(channelGroupKey({ name: 'X', url: 'u' }, 'category'), 'Other')
  assert.equal(channelGroupKey(movie, 'movieCountry'), 'France')
  assert.equal(channelGroupKey(movieNoCode, 'movieCountry'), 'Other')
  assert.equal(channelGroupKey(movie, 'none'), '')
})

test('groupChannels counts, sorts alphabetically and puts Other last', () => {
  const channels = [
    { name: '1', url: 'u', group: 'News' },
    { name: '2', url: 'u', group: 'Sports' },
    { name: '3', url: 'u', group: 'News' },
    { name: '4', url: 'u' },
    { name: '5', url: 'u', group: 'Undefined' },
    { name: '6', url: 'u', group: 'Music' },
  ]
  assert.deepEqual(groupChannels(channels, 'category'), [
    { name: 'Music', count: 1 },
    { name: 'News', count: 2 },
    { name: 'Sports', count: 1 },
    { name: 'Other', count: 1 },
    { name: 'Undefined', count: 1 },
  ])
  assert.deepEqual(groupChannels(channels, 'none'), [])
})
