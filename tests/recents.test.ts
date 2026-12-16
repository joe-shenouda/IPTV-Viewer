import test from 'node:test'
import assert from 'node:assert/strict'
import { addRecent, parseRecents, MAX_RECENTS, RECENTS_KEY } from '../src/lib/recents.ts'

const ch = (name: string, url: string) => ({ name, url })

test('addRecent puts the newest channel first and removes duplicates', () => {
  const list = [ch('A', 'https://a'), ch('B', 'https://b')]
  const next = addRecent(list, ch('B', 'https://b'))
  assert.deepEqual(next.map((c) => c.name), ['B', 'A'])
  const added = addRecent(next, ch('C', 'https://c'))
  assert.deepEqual(added.map((c) => c.name), ['C', 'B', 'A'])
})

test('addRecent ignores entries without a URL and caps the list', () => {
  assert.equal(addRecent([ch('A', 'https://a')], { name: 'x', url: '' }).length, 1)
  let list: { name: string; url: string }[] = []
  for (let i = 0; i < 20; i++) list = addRecent(list, ch('C' + i, 'https://c' + i))
  assert.equal(list.length, MAX_RECENTS)
  assert.equal(list[0].name, 'C19')
  assert.equal(list.some((c) => c.name === 'C0'), false)
})

test('parseRecents tolerates bad input and drops invalid or duplicate rows', () => {
  assert.deepEqual(parseRecents(null), [])
  assert.deepEqual(parseRecents('not json'), [])
  assert.deepEqual(parseRecents('{"a":1}'), [])
  const parsed = parseRecents(JSON.stringify([
    { name: 'A', url: 'https://a', icon: 'https://i', group: 'News', tvgId: 'A.nl' },
    { name: 'A duplicate', url: 'https://a' },
    { name: '', url: 'https://bad' },
    { name: 'Bad url', url: 42 },
    null,
    { name: 'B', url: 'https://b' }
  ]))
  assert.deepEqual(parsed.map((c) => c.name), ['A', 'B'])
  assert.equal(parsed[0].group, 'News')
  assert.equal(RECENTS_KEY, 'iptv-recents-v1')
})
