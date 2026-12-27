import type { Channel } from './m3u'

export const MAX_MULTIVIEW_SLOTS = 4
export const MULTIVIEW_STORAGE_KEY = 'iptv-multiview-v1'

export interface MultiViewState {
  slots: Channel[]
  soloUrl: string | null
}

/** Add or replace a channel in the 2x2 broadcast quad wall (max 4 unique streams). */
export function addToMultiView(state: MultiViewState, channel: Channel): MultiViewState {
  const existingIdx = state.slots.findIndex((c) => c.url === channel.url)
  if (existingIdx !== -1) {
    return { slots: state.slots, soloUrl: channel.url }
  }
  const nextSlots = state.slots.length >= MAX_MULTIVIEW_SLOTS
    ? [...state.slots.slice(1), channel]
    : [...state.slots, channel]
  return {
    slots: nextSlots,
    soloUrl: state.soloUrl ?? channel.url
  }
}

/** Remove a stream from the quad wall and keep solo audio pointing at a remaining slot. */
export function removeFromMultiView(state: MultiViewState, url: string): MultiViewState {
  const nextSlots = state.slots.filter((c) => c.url !== url)
  const soloUrl = state.soloUrl === url ? (nextSlots[0]?.url ?? null) : state.soloUrl
  return { slots: nextSlots, soloUrl }
}

/** Solo audio on a specific slot in the quad wall. */
export function setSoloAudio(state: MultiViewState, url: string): MultiViewState {
  if (!state.slots.some((c) => c.url === url)) return state
  return { slots: state.slots, soloUrl: url }
}

export function parseMultiViewStorage(raw: string | null): MultiViewState {
  if (!raw) return { slots: [], soloUrl: null }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { slots: [], soloUrl: null }
    const obj = parsed as { slots?: unknown[]; soloUrl?: unknown }
    const slots: Channel[] = []
    if (Array.isArray(obj.slots)) {
      for (const item of obj.slots) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        if (typeof rec.name === 'string' && typeof rec.url === 'string' && rec.url.trim()) {
          const ch: Channel = { name: rec.name, url: rec.url }
          if (typeof rec.icon === 'string') ch.icon = rec.icon
          if (typeof rec.group === 'string') ch.group = rec.group
          if (typeof rec.tvgId === 'string') ch.tvgId = rec.tvgId
          if (!slots.some((s) => s.url === ch.url) && slots.length < MAX_MULTIVIEW_SLOTS) {
            slots.push(ch)
          }
        }
      }
    }
    const solo = typeof obj.soloUrl === 'string' && slots.some((s) => s.url === obj.soloUrl)
      ? obj.soloUrl
      : (slots[0]?.url ?? null)
    return { slots, soloUrl: solo }
  } catch {
    return { slots: [], soloUrl: null }
  }
}
