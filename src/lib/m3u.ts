export interface Channel {
  name: string
  url: string
  icon?: string
}

/**
 * Parse an M3U/M3U8 playlist into channels.
 * Handles CRLF line endings, a UTF-8 BOM, blank lines, #EXTINF attributes and
 * quoted tvg-logo URLs. Entries without a name or stream URL are skipped.
 */
export function parseM3U(content: string): Channel[] {
  const lines = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const channels: Channel[] = []
  let pending: { name?: string; icon?: string } = {}

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue // skip blank lines
    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',')
      if (comma !== -1) {
        const name = line.slice(comma + 1).trim()
        if (name) pending.name = name
      }
      const logo = line.match(/tvg-logo="([^"]+)"/i)
      if (logo) pending.icon = logo[1]
      continue
    }
    if (line.startsWith('#')) continue
    if (pending.name) {
      channels.push(pending.icon ? { name: pending.name, url: line, icon: pending.icon } : { name: pending.name, url: line })
    }
    pending = {}
  }
  return channels
}
