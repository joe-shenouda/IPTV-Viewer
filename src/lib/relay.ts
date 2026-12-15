export const RELAY_STORAGE_KEY = 'iptv-relay-template-v1'

/**
 * Build the relay URL for a stream URL.
 * Templates may contain {url} (recommended): https://your-worker.workers.dev/?url={url}
 * Without the placeholder the encoded URL is appended: base + "?url=" + encoded.
 */
export function buildRelayUrl(template: string, streamUrl: string): string {
  const trimmed = template.trim()
  if (!trimmed) return ''
  const encoded = encodeURIComponent(streamUrl)
  if (trimmed.includes('{url}')) return trimmed.replace(/\{url\}/g, encoded)
  if (trimmed.endsWith('?') || trimmed.endsWith('=')) return trimmed + encoded
  return trimmed + '?url=' + encoded
}

/** True when the template is a usable URL for the relay on the current page protocol. */
export function isValidRelayTemplate(template: string, pageProtocol: string): boolean {
  const candidate = template.trim().replace(/\{url\}/g, encodeURIComponent('http://example.com/live.m3u8'))
  try {
    const url = new URL(candidate)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && pageProtocol !== 'https:'
  } catch {
    return false
  }
}
