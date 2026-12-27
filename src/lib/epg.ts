export interface EpgProgramme {
  channelId: string
  start: number
  stop: number
  title: string
  desc?: string
}

export interface ChannelEpg {
  now?: EpgProgramme
  next?: EpgProgramme
  list: EpgProgramme[]
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/** Decode once, strip tags until stable and drop leftover angle brackets so text cannot form markup. */
function cleanText(raw: string): string {
  let current = decodeEntities(raw)
  let previous: string
  do {
    previous = current
    current = current.replace(/<[^>]*>/g, '')
  } while (current !== previous)
  return current.replace(/[<>]/g, '').trim()
}

/** Parse XMLTV timestamps like "20261216120000 +0000" into epoch milliseconds. */
export function parseXmltvTime(value: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?$/.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h, mi, s = '00', tz] = m
  let utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))
  if (tz) {
    const sign = tz[0] === '-' ? -1 : 1
    const offsetMinutes = Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))
    utc -= sign * offsetMinutes * 60000
  }
  return Number.isFinite(utc) ? utc : null
}

/** Parse an XMLTV document into programmes. Namespaced tags and extra attributes are tolerated. */
export function parseXmltv(xml: string): EpgProgramme[] {
  const out: EpgProgramme[] = []
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1]
    const body = m[2]
    const get = (name: string): string => {
      const a = new RegExp(name + '="([^"]*)"').exec(attrs)
      return a ? a[1] : ''
    }
    const start = parseXmltvTime(get('start'))
    const stop = parseXmltvTime(get('stop'))
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)
    const descMatch = /<desc[^>]*>([\s\S]*?)<\/desc>/i.exec(body)
    const channelId = get('channel')
    if (start === null || stop === null || !titleMatch || !channelId) continue
    const title = cleanText(titleMatch[1])
    if (!title) continue
    const programme: EpgProgramme = { channelId, start, stop, title }
    if (descMatch) {
      const desc = cleanText(descMatch[1])
      if (desc) programme.desc = desc
    }
    out.push(programme)
  }
  return out.sort((a, b) => a.start - b.start)
}

/** Programmes for a channel, matched on tvg-id or channel name (case-insensitive). */
export function programmesForChannel(programmes: EpgProgramme[], channel: { name: string; tvgId?: string }, now: number): ChannelEpg {
  const ids = new Set<string>()
  if (channel.tvgId) ids.add(channel.tvgId.toLowerCase())
  if (channel.name) ids.add(channel.name.toLowerCase())
  const list = programmes.filter((p) => ids.has(p.channelId.toLowerCase()))
  const nowPlaying = list.find((p) => p.start <= now && p.stop > now)
  const next = list.find((p) => p.start > now)
  return { now: nowPlaying, next, list }
}

export function formatEpgTime(ms: number): string {
  const d = new Date(ms)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

/** Return 0..100 completion percentage for a live EPG programme at timestamp `now`. */
export function programmeProgress(programme: EpgProgramme, now: number): number {
  const span = programme.stop - programme.start
  if (span <= 0) return 0
  const pct = ((now - programme.start) / span) * 100
  return Math.max(0, Math.min(100, Math.round(pct)))
}
