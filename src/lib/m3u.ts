export interface Channel {
  name: string
  url: string
  icon?: string
  group?: string
  tvgId?: string
}

export type GroupMode = 'none' | 'category' | 'country' | 'language' | 'movieCountry'

/**
 * Parse an M3U/M3U8 playlist into channels.
 * Handles CRLF line endings, a UTF-8 BOM, blank lines, #EXTINF attributes and
 * quoted tvg-logo / group-title / tvg-id attributes. Entries without a name or
 * stream URL are skipped.
 */
export function parseM3U(content: string): Channel[] {
  const lines = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const channels: Channel[] = []
  let pending: { name?: string; icon?: string; group?: string; tvgId?: string } = {}

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue // skip blank lines
    if (line.startsWith('#EXTINF:')) {
      const attrs: Record<string, string> = {}
      const attrRe = /([a-zA-Z][a-zA-Z0-9-]*)="([^"]*)"/g
      let match: RegExpExecArray | null
      while ((match = attrRe.exec(line)) !== null) {
        attrs[match[1].toLowerCase()] = match[2]
      }
      const comma = line.indexOf(',')
      if (comma !== -1) {
        const name = line.slice(comma + 1).trim()
        if (name) pending.name = name
      }
      if (attrs['tvg-logo']) pending.icon = attrs['tvg-logo']
      if (attrs['group-title']) pending.group = attrs['group-title'].trim()
      if (attrs['tvg-id']) pending.tvgId = attrs['tvg-id'].trim()
      continue
    }
    if (line.startsWith('#')) continue
    if (pending.name) {
      const channel: Channel = { name: pending.name, url: line }
      if (pending.icon) channel.icon = pending.icon
      if (pending.group) channel.group = pending.group
      if (pending.tvgId) channel.tvgId = pending.tvgId
      channels.push(channel)
    }
    pending = {}
  }
  return channels
}

let regionNames: Intl.DisplayNames | null = null
try {
  if (typeof Intl !== 'undefined' && 'DisplayNames' in Intl) {
    regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
  }
} catch {
  regionNames = null
}

/** iptv-org tvg-ids look like "00sReplay.us@SD" or "AMC.af" - the part before "@" ends in a 2-letter country code. */
export function countryCodeFromTvgId(tvgId?: string): string {
  if (!tvgId) return ''
  const base = tvgId.split('@')[0]
  const dot = base.lastIndexOf('.')
  if (dot === -1) return ''
  const code = base.slice(dot + 1).toLowerCase()
  return /^[a-z]{2}$/.test(code) ? code : ''
}

export function countryNameFromCode(code: string): string {
  if (!code) return 'Other'
  const upper = code.toUpperCase()
  if (upper === 'UK') return 'United Kingdom'
  try {
    return regionNames?.of(upper) ?? upper
  } catch {
    return upper
  }
}

/** The group a channel belongs to for a given picker mode. */
export function channelGroupKey(channel: Channel, mode: GroupMode): string {
  if (mode === 'none') return ''
  if (mode === 'movieCountry') {
    const code = countryCodeFromTvgId(channel.tvgId)
    return code ? countryNameFromCode(code) : 'Other'
  }
  return channel.group?.trim() || 'Other'
}

/** Group channels for the sidebar picker: name + count, sorted alphabetically with Other/Undefined last. */
export function groupChannels(channels: Channel[], mode: GroupMode): { name: string; count: number }[] {
  if (mode === 'none') return []
  const counts = new Map<string, number>()
  for (const channel of channels) {
    const key = channelGroupKey(channel, mode)
    if (!key) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const tail = new Set(['Other', 'Undefined', 'Unknown'])
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => {
      const aTail = tail.has(a.name)
      const bTail = tail.has(b.name)
      if (aTail !== bTail) return aTail ? 1 : -1
      return a.name.localeCompare(b.name)
    })
}

function escapeM3UAttr(value: string): string {
  return value.replace(/["\r\n]/g, ' ').trim()
}

/** Serialize channels back to a clean #EXTM3U playlist for VLC, Kodi, or backup. */
export function serializeM3U(channels: Channel[]): string {
  const lines = ['#EXTM3U']
  for (const ch of channels) {
    if (!ch.name || !ch.url) continue
    const attrs: string[] = []
    if (ch.tvgId) attrs.push(`tvg-id="${escapeM3UAttr(ch.tvgId)}"`)
    if (ch.icon) attrs.push(`tvg-logo="${escapeM3UAttr(ch.icon)}"`)
    if (ch.group) attrs.push(`group-title="${escapeM3UAttr(ch.group)}"`)
    const attrStr = attrs.length > 0 ? ' ' + attrs.join(' ') : ''
    lines.push(`#EXTINF:-1${attrStr},${ch.name.replace(/[\r\n]/g, ' ').trim()}`)
    lines.push(ch.url.trim())
  }
  return lines.join('\n') + '\n'
}
