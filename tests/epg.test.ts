import test from 'node:test'
import assert from 'node:assert/strict'
import { parseXmltvTime, parseXmltv, programmesForChannel, formatEpgTime } from '../src/lib/epg.ts'

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?><tv>',
  '<channel id="1plus1.ua"><display-name>1+1</display-name></channel>',
  '<programme start="20261216120000 +0000" stop="20261216130000 +0000" channel="1plus1.ua"><title lang="en">News &amp; Weather</title><desc>Daily bulletin</desc></programme>',
  '<programme start="20261216140000 +0000" stop="20261216150000 +0000" channel="1plus1.ua"><title>Film</title></programme>',
  '<programme start="bad" stop="20261216140000 +0000" channel="1plus1.ua"><title>Ignored</title></programme>',
  '</tv>'
].join('')

test('parseXmltvTime converts XMLTV timestamps with offsets to UTC', () => {
  assert.equal(parseXmltvTime('20261216120000 +0000'), Date.UTC(2026, 11, 16, 12, 0, 0))
  assert.equal(parseXmltvTime('20261216130000 +0200'), Date.UTC(2026, 11, 16, 11, 0, 0))
  assert.equal(parseXmltvTime('20261216120000'), Date.UTC(2026, 11, 16, 12, 0, 0))
  assert.equal(parseXmltvTime('not-a-date'), null)
})

test('parseXmltv reads titles, entities, descriptions and skips invalid programmes', () => {
  const progs = parseXmltv(xml)
  assert.equal(progs.length, 2)
  assert.equal(progs[0].title, 'News & Weather')
  assert.equal(progs[0].desc, 'Daily bulletin')
  assert.equal(progs[0].channelId, '1plus1.ua')
  assert.deepEqual(progs.map((p) => p.title).sort(), ['Film', 'News & Weather'])
})

test('parseXmltv strips encoded markup and does not double-decode entities', () => {
  const tricky = '<tv><programme start="20261216120000 +0000" stop="20261216130000 +0000" channel="c">' +
    '<title>&lt;b&gt;Encoded &amp;lt;tag&amp;gt;&lt;/b&gt; &amp; safe</title>' +
    '<desc>&lt;script&gt;alert(1)&lt;/script&gt;plain</desc></programme></tv>'
  const progs = parseXmltv(tricky)
  assert.equal(progs.length, 1)
  assert.equal(progs[0].title, 'Encoded &lt;tag&gt; & safe')
  assert.equal(progs[0].desc, 'alert(1)plain')
})

test('programmesForChannel finds now and next by tvgId or name', () => {
  const progs = parseXmltv(xml)
  const midday = Date.UTC(2026, 11, 16, 12, 30, 0)
  const byId = programmesForChannel(progs, { name: 'Whatever', tvgId: '1plus1.ua' }, midday)
  assert.equal(byId.now?.title, 'News & Weather')
  assert.equal(byId.next?.title, 'Film')
  const byName = programmesForChannel(progs, { name: '1+1' }, midday)
  assert.equal(byName.list.length, 0)
  const empty = programmesForChannel(progs, { name: 'Other' }, midday)
  assert.equal(empty.now, undefined)
  assert.equal(formatEpgTime(Date.UTC(2026, 11, 16, 12, 5, 0)).length, 5)
})
