import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addToMultiView,
  removeFromMultiView,
  setSoloAudio,
  parseMultiViewStorage,
  MAX_MULTIVIEW_SLOTS
} from '../src/lib/multiview.ts'
import { parseM3U, serializeM3U } from '../src/lib/m3u.ts'
import { programmeProgress } from '../src/lib/epg.ts'

test('multiview manages up to 4 unique slots and keeps solo audio consistent', () => {
  let state = { slots: [], soloUrl: null }
  for (let i = 1; i <= 5; i++) {
    state = addToMultiView(state, { name: `Ch ${i}`, url: `https://example.test/${i}.m3u8` })
  }
  assert.equal(state.slots.length, MAX_MULTIVIEW_SLOTS)
  assert.equal(state.slots[0].name, 'Ch 2')
  assert.equal(state.slots[3].name, 'Ch 5')

  state = setSoloAudio(state, 'https://example.test/3.m3u8')
  assert.equal(state.soloUrl, 'https://example.test/3.m3u8')

  // Adding an existing channel focuses solo audio without duplicating
  state = addToMultiView(state, { name: 'Ch 4', url: 'https://example.test/4.m3u8' })
  assert.equal(state.slots.length, 4)
  assert.equal(state.soloUrl, 'https://example.test/4.m3u8')

  state = removeFromMultiView(state, 'https://example.test/4.m3u8')
  assert.equal(state.slots.length, 3)
  assert.equal(state.soloUrl, 'https://example.test/2.m3u8')

  const restored = parseMultiViewStorage(JSON.stringify(state))
  assert.equal(restored.slots.length, 3)
  assert.equal(restored.soloUrl, 'https://example.test/2.m3u8')
})

test('serializeM3U round-trips channel metadata cleanly through parseM3U', () => {
  const sample = [
    { name: 'News HD', url: 'https://cdn.example/news.m3u8', tvgId: 'news.us', icon: 'https://cdn.example/n.png', group: 'News' },
    { name: 'Sports 1', url: 'https://cdn.example/sports.m3u8', group: 'Sports' }
  ]
  const m3u = serializeM3U(sample)
  assert.ok(m3u.startsWith('#EXTM3U\n'))
  const parsed = parseM3U(m3u)
  assert.deepEqual(parsed, sample)
})

test('programmeProgress clamps percentage between 0 and 100', () => {
  const p = { channelId: 'ch1', start: 1000, stop: 2000, title: 'Live News' }
  assert.equal(programmeProgress(p, 500), 0)
  assert.equal(programmeProgress(p, 1250), 25)
  assert.equal(programmeProgress(p, 1500), 50)
  assert.equal(programmeProgress(p, 2500), 100)
})
