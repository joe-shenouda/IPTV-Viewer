export interface RecentChannel {
  name: string
  url: string
  icon?: string
  group?: string
  tvgId?: string
}

export const RECENTS_KEY = 'iptv-recents-v1'
export const MAX_RECENTS = 12

/** Add a channel to the front of the recently-watched list, deduplicated by URL, capped at MAX_RECENTS. */
export function addRecent<T extends { url: string }>(list: T[], channel: T): T[] {
  if (!channel || !channel.url) return list
  const without = list.filter((item) => item.url !== channel.url)
  return [channel, ...without].slice(0, MAX_RECENTS)
}

/** Parse a localStorage value into a safe list of recent channels. Invalid entries are dropped. */
export function parseRecents(raw: string | null): RecentChannel[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const out: RecentChannel[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.name !== 'string' || typeof record.url !== 'string' || !record.name || !record.url) continue
      if (out.some((x) => x.url === record.url)) continue
      const channel: RecentChannel = { name: record.name, url: record.url }
      if (typeof record.icon === 'string') channel.icon = record.icon
      if (typeof record.group === 'string') channel.group = record.group
      if (typeof record.tvgId === 'string') channel.tvgId = record.tvgId
      out.push(channel)
      if (out.length >= MAX_RECENTS) break
    }
    return out
  } catch {
    return []
  }
}
