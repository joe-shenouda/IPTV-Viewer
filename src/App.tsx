import { useState, useCallback, useRef, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import { VideoPlayer } from './components/VideoPlayer'
import { Tv, Upload, Film, Star, Search, AlertTriangle, ExternalLink, History, Download, WifiOff, Share2, CalendarClock } from 'lucide-react'
import { parseM3U, channelGroupKey, groupChannels, type Channel, type GroupMode } from './lib/m3u'
import { buildRelayUrl, DEFAULT_RELAY_TEMPLATE, isValidRelayTemplate, RELAY_STORAGE_KEY } from './lib/relay'
import { addRecent, parseRecents, RECENTS_KEY, type RecentChannel } from './lib/recents'
import { parseXmltv, programmesForChannel, formatEpgTime, type EpgProgramme } from './lib/epg'

const FAVORITES_KEY = 'iptv-favorites-v1'
const EPG_KEY = 'iptv-epg-url'
const SHOW_GUIDE_KEY = 'iptv-show-guide'
const ITEM_HEIGHT = 52
const RENDER_WINDOW = 50

interface PlaylistSource {
  id: string
  group: string
  label: string
  url: string
  groupMode: GroupMode
  groupLabel: string
  groupLabelPlural: string
}

const SOURCES: PlaylistSource[] = [
  { id: 'all', group: 'iptv-org', label: 'All Channels', url: 'https://iptv-org.github.io/iptv/index.m3u', groupMode: 'category', groupLabel: 'Category', groupLabelPlural: 'categories' },
  { id: 'category', group: 'iptv-org', label: 'Grouped by Category', url: 'https://iptv-org.github.io/iptv/index.category.m3u', groupMode: 'category', groupLabel: 'Category', groupLabelPlural: 'categories' },
  { id: 'country', group: 'iptv-org', label: 'Grouped by Country', url: 'https://iptv-org.github.io/iptv/index.country.m3u', groupMode: 'country', groupLabel: 'Country', groupLabelPlural: 'countries' },
  { id: 'language', group: 'iptv-org', label: 'Grouped by Language', url: 'https://iptv-org.github.io/iptv/index.language.m3u', groupMode: 'language', groupLabel: 'Language', groupLabelPlural: 'languages' },
  { id: 'movies', group: 'iptv-org', label: 'Movies', url: 'https://iptv-org.github.io/iptv/categories/movies.m3u', groupMode: 'movieCountry', groupLabel: 'Country', groupLabelPlural: 'countries' },
]

const DEFAULT_SOURCE = SOURCES[0]
const SOURCE_GROUPS = ['iptv-org']
const REPO_LINKS = [
  { label: 'iptv-org/iptv', url: 'https://github.com/iptv-org/iptv' },
]

function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (!raw) return new Set()
    const list: unknown = JSON.parse(raw)
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function isInsecureUrl(url: string): boolean {
  return /^http:\/\//i.test(url)
}

function isMixedContent(url: string): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'https:' && isInsecureUrl(url)
}

function toHttps(url: string): string {
  return url.replace(/^http:\/\//i, 'https://')
}

function App() {
  const [channels, setChannels] = useState<Channel[]>([])
  const [currentChannel, setCurrentChannel] = useState<Channel | null>(null)
  const [sourceId, setSourceId] = useState<string>(DEFAULT_SOURCE.id)
  const [group, setGroup] = useState('')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavorites())
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [recents, setRecents] = useState<RecentChannel[]>(() => {
    try {
      return parseRecents(localStorage.getItem(RECENTS_KEY))
    } catch {
      return []
    }
  })
  const [recentsOnly, setRecentsOnly] = useState(false)
  const [customUrl, setCustomUrl] = useState('')
  const [customLoading, setCustomLoading] = useState(false)
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const playerBoxRef = useRef<HTMLDivElement>(null)
  const filteredRef = useRef<Channel[]>([])
  const sharedApplied = useRef(false)
  const [epgProgrammes, setEpgProgrammes] = useState<EpgProgramme[]>([])
  const [epgUrlInput, setEpgUrlInput] = useState<string>(() => {
    try { return localStorage.getItem(EPG_KEY) || '' } catch { return '' }
  })
  const [epgError, setEpgError] = useState('')
  const [showGuide, setShowGuide] = useState(false)
  const [sharedCopied, setSharedCopied] = useState(false)
  const [epgLoading, setEpgLoading] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [favMessage, setFavMessage] = useState('')
  const [playError, setPlayError] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [copiedUrl, setCopiedUrl] = useState('')
  const [blockedMixed, setBlockedMixed] = useState(false)
  const [probedOk, setProbedOk] = useState('')
  const [streamPhase, setStreamPhase] = useState<'idle' | 'connecting' | 'playing'>('idle')
  const [slowStream, setSlowStream] = useState(false)
  const [relayTemplate, setRelayTemplate] = useState<string>(() => {
    try {
      return localStorage.getItem(RELAY_STORAGE_KEY) || DEFAULT_RELAY_TEMPLATE
    } catch {
      return DEFAULT_RELAY_TEMPLATE
    }
  })
  const [relayInput, setRelayInput] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(RELAY_STORAGE_KEY)
      return saved && saved !== DEFAULT_RELAY_TEMPLATE ? saved : ''
    } catch {
      return ''
    }
  })
  const [relayActive, setRelayActive] = useState(false)
  const [relayTried, setRelayTried] = useState(false)
  const [relayFailed, setRelayFailed] = useState(false)
  const [relayFailMessage, setRelayFailMessage] = useState('')
  const [relayError, setRelayError] = useState('')
  const probeSeq = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)
  const activeSource = SOURCES.find((s) => s.id === sourceId) ?? null

  // Selecting a channel: for http:// streams on an https page, first probe whether the same stream answers on https://.
  const activateChannel = useCallback((channel: Channel | null) => {
    try {
      if (channel) {
        const params = new URLSearchParams(window.location.search)
        params.set('channel', channel.url)
        params.set('name', channel.name)
        window.history.replaceState(null, '', window.location.pathname + '?' + params.toString() + window.location.hash)
      } else {
        window.history.replaceState(null, '', window.location.pathname + window.location.hash)
      }
    } catch {
      // history API unavailable
    }
    setCurrentChannel(channel)
    setPlayError('')
    setCopiedUrl('')
    setBlockedMixed(false)
    setProbedOk('')
    setRelayActive(false)
    setRelayTried(false)
    setRelayFailed(false)
    setRelayFailMessage('')
    setSlowStream(false)
    setStreamPhase(channel ? 'connecting' : 'idle')
    probeSeq.current += 1
    if (!channel || !isMixedContent(channel.url)) return
    const seq = probeSeq.current
    const httpsUrl = toHttps(channel.url)
    void (async () => {
      let ok: boolean
      try {
        await fetch(httpsUrl, { mode: 'no-cors', signal: AbortSignal.timeout(4000) })
        ok = true
      } catch {
        ok = false
      }
      if (probeSeq.current !== seq) return
      if (ok) {
        setProbedOk(channel.url)
        return
      }
      // No https version: use the optional HTTPS relay for http:// channels when one is configured.
      const relayUrl = relayTemplate.trim() ? buildRelayUrl(relayTemplate, channel.url) : ''
      if (relayUrl) {
        setRelayTried(true)
        setRelayActive(true)
      } else {
        setBlockedMixed(true)
      }
    })()
  }, [relayTemplate])

  // Open a shared channel link (?channel=<url>&name=<name>) once on load.
  useEffect(() => {
    if (sharedApplied.current) return
    sharedApplied.current = true
    let shared: Channel | null = null
    try {
      const params = new URLSearchParams(window.location.search)
      const sharedUrl = params.get('channel')
      if (sharedUrl) shared = { name: params.get('name') || 'Shared channel', url: sharedUrl }
    } catch {
      shared = null
    }
    if (!shared) return
    const channelToOpen = shared
    const timer = window.setTimeout(() => activateChannel(channelToOpen), 0)
    return () => window.clearTimeout(timer)
  }, [activateChannel])

  const loadEpg = useCallback(async (rawUrl: string) => {
    const url = rawUrl.trim()
    if (!url) return
    setEpgLoading(true)
    setEpgError('')
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const text = await response.text()
      const programmes = parseXmltv(text)
      if (programmes.length === 0) throw new Error('empty')
      setEpgProgrammes(programmes)
      try { localStorage.setItem(EPG_KEY, url) } catch { /* ignore */ }
    } catch {
      setEpgError('Could not load or parse that XMLTV guide. Check the URL (CORS must be allowed) and that it contains <programme> entries.')
      setEpgProgrammes([])
    } finally {
      setEpgLoading(false)
    }
  }, [])

  useEffect(() => {
    let saved = ''
    try { saved = localStorage.getItem(EPG_KEY) || '' } catch { /* ignore */ }
    const initial = saved
    if (!initial) return
    const timer = window.setTimeout(() => { void loadEpg(initial) }, 0)
    return () => window.clearTimeout(timer)
  }, [loadEpg])

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  const epgInfo = currentChannel ? programmesForChannel(epgProgrammes, currentChannel, nowMs) : { list: [] as EpgProgramme[] }

  const shareChannel = async () => {
    if (!currentChannel) return
    try {
      await navigator.clipboard.writeText(window.location.href)
      setSharedCopied(true)
      window.setTimeout(() => setSharedCopied(false), 2000)
    } catch {
      setSharedCopied(false)
    }
  }

  const exportFavorites = () => {
    const names = new Map<string, string>()
    channels.forEach((c) => { if (favorites.has(c.url)) names.set(c.url, c.name) })
    recents.forEach((r) => { if (favorites.has(r.url) && !names.has(r.url)) names.set(r.url, r.name) })
    const data = Array.from(favorites).map((url) => ({ url, name: names.get(url) || url }))
    const blob = new Blob([JSON.stringify({ version: 1, favourites: data }, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'iptv-favourites.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    setFavMessage('Exported ' + data.length + ' favourite(s)')
  }

  const importFavorites = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed: unknown = JSON.parse(String(reader.result || ''))
        const items: unknown[] = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { favourites?: unknown[] }).favourites) ? (parsed as { favourites: unknown[] }).favourites : [])
        const urls = items.map((item) => typeof item === 'string' ? item : (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string' ? (item as { url: string }).url : '')).filter((u) => u)
        if (urls.length === 0) {
          setFavMessage('No favourites found in that file')
          return
        }
        setFavorites((prev) => {
          const next = new Set(prev)
          urls.forEach((u) => next.add(u))
          try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next))) } catch { /* ignore */ }
          return next
        })
        setFavMessage('Imported ' + urls.length + ' favourite(s)')
      } catch {
        setFavMessage('Could not read that favourites file')
      }
    }
    reader.readAsText(file)
  }

  const processM3UContent = useCallback((content: string, sourceLabel: string) => {
    const newChannels = parseM3U(content)
    setChannels(newChannels)
    setGroup('')
    // Do not auto-select or auto-play a channel: browsers block play() without a user gesture
    // (NotAllowedError). Playback starts when the user clicks a channel or presses play.
    setCurrentChannel(null)
    setPlayError('')
    setCopiedUrl('')
    setBlockedMixed(false)
    setProbedOk('')
    probeSeq.current += 1
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
    setStatus(newChannels.length > 0 ? sourceLabel + ': ' + newChannels.length.toLocaleString() + ' channels - pick a channel to start' : sourceLabel + ': no channels found in this playlist')
  }, [])

  // After 9 seconds without playback, tell the user the stream is probably offline.
  useEffect(() => {
    if (!currentChannel || streamPhase === 'playing') return
    if (blockedMixed) return
    if (isMixedContent(currentChannel.url) && probedOk !== currentChannel.url) return
    const timer = window.setTimeout(() => setSlowStream(true), 9000)
    return () => window.clearTimeout(timer)
  }, [currentChannel, streamPhase, blockedMixed, probedOk])

  const loadSource = useCallback(async (source: PlaylistSource) => {
    setStatus('Loading ' + source.label + '...')
    try {
      const response = await fetch(source.url)
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const content = await response.text()
      processM3UContent(content, source.label)
    } catch (error) {
      console.error('Error loading M3U file:', error)
      setStatus('Could not load ' + source.label + '. Check your connection and try again.')
    }
  }, [processM3UContent])

  // Preload the default iptv-org all-channels playlist when the viewer opens.
  useEffect(() => {
    const timer = window.setTimeout(() => { void loadSource(DEFAULT_SOURCE) }, 0)
    return () => window.clearTimeout(timer)
  }, [loadSource])

  const onSourceChange = (id: string) => {
    if (id === 'upload') return
    const source = SOURCES.find((s) => s.id === id)
    if (!source) return
    setSourceId(source.id)
    void loadSource(source)
  }

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const file = acceptedFiles[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (e) => {
      const content = e.target?.result as string
      setSourceId('upload')
      processM3UContent(content, file.name)
    }
    reader.readAsText(file)
  }, [processM3UContent])

  const { getRootProps, getInputProps, open, isDragActive } = useDropzone({
    onDrop,
    noClick: true,
    accept: { 'audio/x-mpegurl': ['.m3u', '.m3u8'], 'application/vnd.apple.mpegurl': ['.m3u8'], 'text/plain': ['.m3u', '.m3u8'] }
  })

  const loadCustomUrl = async () => {
    const url = customUrl.trim()
    if (!url) return
    setCustomLoading(true)
    setStatus('Loading custom playlist...')
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const content = await response.text()
      setSourceId('upload')
      processM3UContent(content, 'Custom URL')
      setCustomUrl('')
    } catch {
      setStatus('Could not load the playlist URL. Use a reachable .m3u/.m3u8 URL that allows browser requests (CORS).')
    } finally {
      setCustomLoading(false)
    }
  }

  useEffect(() => {
    const goOnline = () => setOffline(false)
    const goOffline = () => setOffline(true)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as unknown as { prompt: () => Promise<void> })
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      if (event.key === '/' && !typing) {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape' && document.activeElement === searchRef.current && search) {
        setSearch('')
        setScrollTop(0)
        if (listRef.current) listRef.current.scrollTop = 0
      }
      if (typing) return
      if (event.code === 'Space') {
        const video = document.querySelector('video') as HTMLVideoElement | null
        if (video) {
          event.preventDefault()
          if (video.paused) void video.play().catch(() => { /* user gesture required or unavailable */ })
          else video.pause()
        }
      } else if (event.key === 'f' || event.key === 'F') {
        const box = playerBoxRef.current
        if (box) {
          if (document.fullscreenElement) void document.exitFullscreen()
          else void box.requestFullscreen().catch(() => { /* not allowed */ })
        }
      } else if (event.key === 'm' || event.key === 'M') {
        const video = document.querySelector('video') as HTMLVideoElement | null
        if (video) video.muted = !video.muted
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const list = filteredRef.current
        if (list.length === 0) return
        event.preventDefault()
        const idx = currentChannel ? list.findIndex((c) => c.url === currentChannel.url) : -1
        const nextIdx = event.key === 'ArrowDown' ? (idx < 0 ? 0 : Math.min(list.length - 1, idx + 1)) : (idx < 0 ? list.length - 1 : Math.max(0, idx - 1))
        const next = list[nextIdx]
        if (next) {
          activateChannel(next)
          setScrollTop(Math.max(0, nextIdx * ITEM_HEIGHT - 120))
          if (listRef.current) listRef.current.scrollTop = Math.max(0, nextIdx * ITEM_HEIGHT - 120)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [search, currentChannel, activateChannel])

  const handleInstall = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    setInstallPrompt(null)
  }

  const toggleFavorite = (url: string) => {
    setFavorites((prev) => {
      const next = new Set(prev)
      if (next.has(url)) next.delete(url)
      else next.add(url)
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)))
      } catch {
        // storage can be unavailable (private mode); favourites still work for this session
      }
      return next
    })
  }

  const groupMode: GroupMode = activeSource?.groupMode ?? 'none'
  const groups = groupChannels(channels, groupMode)
  const recentChannels: Channel[] = recents.map((item) => ({
    name: item.name,
    url: item.url,
    ...(item.icon ? { icon: item.icon } : {}),
    ...(item.group ? { group: item.group } : {}),
    ...(item.tvgId ? { tvgId: item.tvgId } : {})
  }))
  const baseList = recentsOnly ? recentChannels : channels

  const searchQuery = search.trim().toLowerCase()
  const filtered = baseList.filter((c) => {
    if (!recentsOnly && group && groupMode !== 'none' && channelGroupKey(c, groupMode) !== group) return false
    if (favoritesOnly && !favorites.has(c.url)) return false
    if (searchQuery && !c.name.toLowerCase().includes(searchQuery)) return false
    return true
  })


  useEffect(() => {
    filteredRef.current = filtered
  }, [filtered])
  const total = filtered.length
  const start = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 5)
  const visible = filtered.slice(start, start + RENDER_WINDOW)

  const selectChannel = (channel: Channel) => {
    activateChannel(channel)
  }

  const handlePlaying = useCallback(() => {
    setStreamPhase('playing')
    if (currentChannel) {
      setRecents((prev) => {
        const next = addRecent(prev, {
          name: currentChannel.name,
          url: currentChannel.url,
          ...(currentChannel.icon ? { icon: currentChannel.icon } : {}),
          ...(currentChannel.group ? { group: currentChannel.group } : {}),
          ...(currentChannel.tvgId ? { tvgId: currentChannel.tvgId } : {})
        })
        try {
          localStorage.setItem(RECENTS_KEY, JSON.stringify(next))
        } catch {
          // storage unavailable; recents still work for this session
        }
        return next
      })
    }
  }, [currentChannel])

  const handlePlayerError = useCallback((message: string) => {
    const hasRelay = relayTemplate.trim() !== ''
    if (currentChannel && hasRelay && !relayActive && !relayTried) {
      // Direct playback failed (mixed content probe, CORS, timeout, ...): retry once through the HTTPS relay.
      setRelayTried(true)
      setRelayActive(true)
      setRelayFailed(false)
      setRelayFailMessage('')
      setStreamPhase('connecting')
      return
    }
    setStreamPhase('idle')
    if (currentChannel && isMixedContent(currentChannel.url)) {
      if (relayActive) {
        setRelayActive(false)
        setRelayFailed(true)
        setRelayFailMessage(message)
      }
      setBlockedMixed(true)
      return
    }
    if (relayActive) {
      setRelayActive(false)
      setPlayError(message + ' (The HTTPS relay was tried as well and returned the same problem.)')
      return
    }
    setPlayError(message)
  }, [currentChannel, relayActive, relayTried, relayTemplate])

  const saveRelay = () => {
    const value = relayInput.trim()
    if (!value) {
      clearRelay()
      return
    }
    if (!isValidRelayTemplate(value, window.location.protocol)) {
      setRelayError(window.location.protocol === 'https:'
        ? 'Enter an https:// relay URL - an http:// relay would be blocked on this https page.'
        : 'Enter a valid relay URL, for example https://your-worker.workers.dev/?url={url}')
      return
    }
    setRelayError('')
    setRelayTemplate(value)
    try {
      localStorage.setItem(RELAY_STORAGE_KEY, value)
    } catch {
      // storage unavailable: the relay stays active for this session
    }
  }

  const clearRelay = () => {
    setRelayInput('')
    setRelayTemplate(DEFAULT_RELAY_TEMPLATE)
    setRelayError('')
    try {
      localStorage.removeItem(RELAY_STORAGE_KEY)
    } catch {
      // ignore
    }
  }

  const copyStreamUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(url)
    } catch {
      setCopiedUrl('')
    }
  }

  const resetScroll = () => setScrollTop(0)

  return (
    <div {...getRootProps({ className: 'relative flex flex-col h-screen bg-gray-900 text-white' })}>
      <input {...getInputProps()} />
      {isDragActive && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-blue-900/60 text-lg font-semibold">
          Drop an M3U playlist to load it
        </div>
      )}
      <header className="bg-gray-800 p-4 flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold flex items-center">
          <Tv className="mr-2" /> Full Screen TV Viewer
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Playlist source"
            value={sourceId}
            onChange={(e) => onSourceChange(e.target.value)}
            className="bg-gray-700 border border-gray-600 rounded px-2 py-2 text-sm max-w-[300px] outline-none focus:ring-2 focus:ring-blue-500"
          >
            {sourceId === 'upload' && <option value="upload" disabled>Uploaded file (local)</option>}
            {SOURCE_GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {SOURCES.filter((s) => s.group === group).map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            onClick={() => { setSourceId('all'); void loadSource(DEFAULT_SOURCE) }}
            className="bg-green-700 hover:bg-green-800 px-4 py-2 rounded flex items-center"
          >
            <Tv className="mr-2" /> TV
          </button>
          <button
            onClick={() => { setSourceId('movies'); void loadSource(SOURCES.find((s) => s.id === 'movies') as PlaylistSource) }}
            className="bg-red-700 hover:bg-red-800 px-4 py-2 rounded flex items-center"
          >
            <Film className="mr-2" /> Movies
          </button>
          {installPrompt && (
            <button type="button" onClick={() => { void handleInstall() }} className="bg-indigo-500 hover:bg-indigo-600 px-4 py-2 rounded flex items-center">
              <Download className="mr-2" /> Install app
            </button>
          )}
          {offline && (
            <span role="status" className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-1 text-xs text-amber-200">
              <WifiOff className="w-3 h-3" /> Offline - cached shell
            </span>
          )}
          <button
            type="button"
            onClick={open}
            className="bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded flex items-center"
          >
            <Upload className="mr-2" /> Upload M3U
          </button>
        </div>
      </header>
      <main className="flex flex-grow overflow-hidden min-h-0">
        <div className="w-1/4 min-w-[260px] max-w-[420px] flex flex-col bg-gray-800 border-r border-gray-700">
          <div className="p-3 space-y-2 border-b border-gray-700">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Channels</h2>
              <span className="text-xs text-gray-400">{total.toLocaleString()} shown</span>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 w-4 h-4 text-gray-400" />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => { setSearch(e.target.value); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                placeholder="Search channels (press /)"
                aria-label="Search channels"
                className="w-full pl-8 pr-2 py-1.5 rounded bg-gray-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {activeSource && groupMode !== 'none' && groups.length > 0 && (
              <label className="flex items-center gap-2 text-xs text-gray-400">
                <span className="shrink-0">{activeSource.groupLabel}</span>
                <select
                  aria-label={'Filter by ' + activeSource.groupLabel.toLowerCase()}
                  value={group}
                  onChange={(e) => { setGroup(e.target.value); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                  className="w-full rounded bg-gray-700 px-2 py-1.5 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">All {activeSource.groupLabelPlural} ({channels.length.toLocaleString()})</option>
                  {groups.map((g) => (
                    <option key={g.name} value={g.name}>{g.name} ({g.count.toLocaleString()})</option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { setFavoritesOnly((v) => { const next = !v; if (next) setRecentsOnly(false); return next }); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                aria-pressed={favoritesOnly}
                className={'flex items-center text-xs px-2 py-1 rounded ' + (favoritesOnly ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600')}
              >
                <Star className="w-3 h-3 mr-1" /> Favourites only ({favorites.size})
              </button>
              <button
                type="button"
                onClick={() => { setRecentsOnly((v) => { const next = !v; if (next) setFavoritesOnly(false); return next }); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                aria-pressed={recentsOnly}
                className={'flex items-center text-xs px-2 py-1 rounded ' + (recentsOnly ? 'bg-sky-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600')}
              >
                <History className="w-3 h-3 mr-1" /> Recently watched ({recents.length})
              </button>
              {recentsOnly && recents.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setRecents([]); setRecentsOnly(false); try { localStorage.removeItem(RECENTS_KEY) } catch { /* ignore */ } }}
                  className="text-xs px-2 py-1 rounded bg-gray-700 text-gray-300 hover:bg-gray-600"
                >
                  Clear recents
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => { setShowGuide((v) => { const next = !v; try { localStorage.setItem(SHOW_GUIDE_KEY, next ? '1' : '0') } catch { /* ignore */ } return next }) }}
                aria-pressed={showGuide}
                className={'flex items-center rounded px-2 py-1 ' + (showGuide ? 'bg-sky-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600')}
              >
                <CalendarClock className="w-3 h-3 mr-1" /> TV guide
              </button>
              {epgInfo.now && (
                <span className="truncate text-emerald-300" title={epgInfo.now.title}>Now: {epgInfo.now.title} ({formatEpgTime(epgInfo.now.start)}-{formatEpgTime(epgInfo.now.stop)})</span>
              )}
              {!epgInfo.now && currentChannel && epgProgrammes.length > 0 && (
                <span className="text-gray-400">No guide data for this channel</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <button type="button" onClick={exportFavorites} className="rounded bg-gray-700 px-2 py-1 text-gray-200 hover:bg-gray-600">Export favs</button>
              <label className="rounded bg-gray-700 px-2 py-1 text-gray-200 hover:bg-gray-600 cursor-pointer">
                Import favs
                <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { importFavorites(e.target.files?.[0]); e.target.value = '' }} />
              </label>
              {favMessage && <span className="text-gray-400">{favMessage}</span>}
            </div>
            <div className="flex gap-1">
              <input
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void loadCustomUrl() } }}
                placeholder="Load playlist URL (.m3u)"
                aria-label="Playlist URL"
                spellCheck={false}
                className="min-w-0 flex-1 rounded bg-gray-700 px-2 py-1.5 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => { void loadCustomUrl() }}
                disabled={customLoading || !customUrl.trim()}
                className="rounded bg-blue-500 px-2 py-1 text-xs text-white hover:bg-blue-600 disabled:opacity-50"
              >
                {customLoading ? '...' : 'Load'}
              </button>
            </div>
            {status && <p className="text-xs text-gray-400" role="status">{status}</p>}
          </div>
          <div
            ref={listRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="relative flex-1 overflow-y-auto"
            data-testid="channel-list"
          >
            {total === 0 ? (
              <p className="p-4 text-sm text-gray-400">
                {recentsOnly ? 'No recently watched channels yet - play a channel and it will appear here.' : channels.length === 0 ? 'No playlist loaded yet. Pick a source above or upload an M3U file.' : 'No channels match this filter.'}
              </p>
            ) : (
              <ul style={{ height: total * ITEM_HEIGHT, position: 'relative' }}>
                {visible.map((channel, i) => {
                  const index = start + i
                  const active = currentChannel?.url === channel.url
                  const fav = favorites.has(channel.url)
                  return (
                    <li
                      key={channel.url + ':' + index}
                      style={{ position: 'absolute', top: index * ITEM_HEIGHT, left: 0, right: 0, height: ITEM_HEIGHT }}
                      className={'flex items-center pr-1 ' + (active ? 'bg-gray-700' : 'hover:bg-gray-700')}
                    >
                      <button type="button" onClick={() => selectChannel(channel)} className="flex min-w-0 flex-1 items-center px-2 h-full text-left">
                        {channel.icon ? (
                          <img
                            src={channel.icon}
                            alt=""
                            loading="lazy"
                            className="w-6 h-6 mr-2 object-contain shrink-0"
                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden' }}
                          />
                        ) : (
                          <span className="w-6 h-6 mr-2 shrink-0" />
                        )}
                        <span className="truncate font-medium">{channel.name}</span>
                        {isInsecureUrl(channel.url) && (
                          <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">http</span>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={fav ? 'Remove ' + channel.name + ' from favourites' : 'Add ' + channel.name + ' to favourites'}
                        aria-pressed={fav}
                        onClick={() => toggleFavorite(channel.url)}
                        className="p-2 text-gray-400 hover:text-yellow-400 shrink-0"
                      >
                        <Star className={'w-4 h-4' + (fav ? ' fill-yellow-400 text-yellow-400' : '')} />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          <details className="border-t border-gray-700 px-3 py-2 text-[11px] text-gray-400">
            <summary className="cursor-pointer select-none hover:text-gray-200">TV guide (XMLTV EPG){epgProgrammes.length > 0 ? ' - ' + epgProgrammes.length.toLocaleString() + ' programmes' : ''}</summary>
            <div className="mt-2 space-y-2">
              <p>Paste an XMLTV (.xml / .xml.gz not supported) guide URL to show now/next and the programme guide. Channels match on tvg-id or channel name.</p>
              <input
                value={epgUrlInput}
                onChange={(e) => setEpgUrlInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void loadEpg(epgUrlInput) } }}
                placeholder="https://example.com/epg.xml"
                aria-label="XMLTV guide URL"
                spellCheck={false}
                className="w-full rounded bg-gray-700 px-2 py-1.5 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => { void loadEpg(epgUrlInput) }} disabled={epgLoading} className="rounded bg-blue-500 px-2 py-1 text-xs text-white hover:bg-blue-600 disabled:opacity-50">{epgLoading ? 'Loading...' : 'Load guide'}</button>
                <button type="button" onClick={() => { setEpgProgrammes([]); setEpgError(''); try { localStorage.removeItem(EPG_KEY) } catch { /* ignore */ } setEpgUrlInput('') }} className="rounded bg-gray-700 px-2 py-1 text-xs text-white hover:bg-gray-600">Clear guide</button>
              </div>
              {epgError && <p className="text-red-300">{epgError}</p>}
            </div>
          </details>
          <details className="border-t border-gray-700 px-3 py-2 text-[11px] text-gray-400">
            <summary className="cursor-pointer select-none hover:text-gray-200">HTTPS relay for http:// channels{relayTemplate === DEFAULT_RELAY_TEMPLATE ? ' (default)' : ''}</summary>
            <div className="mt-2 space-y-2">
              <p>
                Browsers block http:// streams on an https page. By default those channels (and any channel whose direct playback fails) are
                loaded through the HTTPS relay at <code>www.shenouda.nl/iptv-relay/</code>. Paste a different relay URL below to use your own
                (the Cloudflare Worker in <code>worker/</code>, the PHP relay in <code>relay/php/</code> or the local helper in <code>tools/</code>).
              </p>
              <input
                value={relayInput}
                onChange={(e) => setRelayInput(e.target.value)}
                placeholder="https://your-worker.workers.dev/?url={url}"
                aria-label="HTTPS relay URL"
                spellCheck={false}
                className="w-full rounded bg-gray-700 px-2 py-1.5 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={saveRelay} className="rounded bg-blue-500 px-2 py-1 text-xs text-white hover:bg-blue-600">Save relay</button>
                <button type="button" onClick={clearRelay} className="rounded bg-gray-700 px-2 py-1 text-xs text-white hover:bg-gray-600">Clear</button>
              </div>
              {relayError && <p className="text-red-300">{relayError}</p>}
              {relayTemplate && <p className="break-all text-emerald-300">Active relay: {relayTemplate}{relayTemplate === DEFAULT_RELAY_TEMPLATE ? ' (default)' : ''}</p>}
            </div>
          </details>
          <div className="p-2 border-t border-gray-700 text-[11px] text-gray-400">
            <a href="https://joe-shenouda.github.io/" target="_blank" rel="noreferrer" className="mr-2 underline decoration-dotted hover:text-gray-200">More tools by Joe Shenouda</a>
            <span className="mr-1">Source repos:</span>
            {REPO_LINKS.map((link, i) => (
              <span key={link.url}>
                {i > 0 && <span className="mx-1 text-gray-600">·</span>}
                <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center hover:text-gray-200 underline decoration-dotted">
                  {link.label}<ExternalLink className="ml-0.5 w-2.5 h-2.5" />
                </a>
              </span>
            ))}
          </div>
        </div>
        <div ref={playerBoxRef} className="w-3/4 relative bg-black">
          {currentChannel && (
            <button
              type="button"
              onClick={() => { void shareChannel() }}
              title="Copy a link that opens this channel"
              className="absolute left-3 top-3 z-20 rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white ring-1 ring-white/15 hover:bg-black/85"
            >
              <Share2 className="inline w-3.5 h-3.5 mr-1" />{sharedCopied ? 'Link copied!' : 'Share channel'}
            </button>
          )}
          {showGuide && currentChannel && (
            <div className="absolute bottom-3 left-3 right-3 z-20 max-h-[55%] overflow-y-auto rounded-xl bg-gray-900/95 p-3 text-sm ring-1 ring-white/15">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold">TV guide - {currentChannel.name}</span>
                <button type="button" onClick={() => setShowGuide(false)} aria-label="Close TV guide" className="rounded bg-white/10 px-2 py-0.5 text-xs hover:bg-white/20">Close</button>
              </div>
              {epgInfo.list.length === 0 ? (
                <p className="text-xs text-gray-400">No guide entries for this channel yet. Open "TV guide (XMLTV EPG)" in the sidebar and load an XMLTV guide URL.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {epgInfo.list.slice(Math.max(0, epgInfo.list.findIndex((p) => p.stop > nowMs)), Math.max(0, epgInfo.list.findIndex((p) => p.stop > nowMs)) + 40).map((p, i) => {
                    const live = p.start <= nowMs && p.stop > nowMs
                    return (
                      <li key={p.start + '-' + i} className={'rounded px-2 py-1 ' + (live ? 'bg-sky-500/20 text-sky-200' : 'text-gray-300')}>
                        <span className="font-mono mr-2">{formatEpgTime(p.start)}-{formatEpgTime(p.stop)}</span>{p.title}{live ? ' (now)' : ''}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
          {currentChannel ? (
            isMixedContent(currentChannel.url) && blockedMixed ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-lg">
                  <AlertTriangle className="mx-auto mb-3 w-10 h-10 text-yellow-400" />
                  <p className="text-xl font-semibold mb-2">This stream is only available over http://</p>
                  <p className="text-gray-400 text-sm">
                    &quot;{currentChannel.name}&quot; points to a plain http:// URL. Browsers block http streams on an https page (mixed content)
                    {relayFailed
                      ? ', and the HTTPS relay could not load it either. Check the relay URL in the sidebar or try another channel.'
                      : ', and the stream did not answer on https either. Pick another channel, add an HTTPS relay in the sidebar (Cloudflare Worker included in the repo) to play http:// channels over https, or copy the URL into VLC, which is not limited by the browser.'}
                  </p>
                  {relayFailed && relayFailMessage && (
                    <p className="mt-2 text-xs text-red-300">Relay error: {relayFailMessage}</p>
                  )}
                  <p className="text-gray-500 text-xs mt-2 break-all">{currentChannel.url}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => { void copyStreamUrl(currentChannel.url) }}
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-sm"
                    >
                      {copiedUrl === currentChannel.url ? 'Copied!' : 'Copy stream URL'}
                    </button>
                    <a
                      href={currentChannel.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 text-sm ring-1 ring-white/15"
                    >
                      Open http URL in new tab
                    </a>
                  </div>
                </div>
              </div>
            ) : isMixedContent(currentChannel.url) && probedOk !== currentChannel.url && !relayActive ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-md">
                  <p className="text-lg font-semibold mb-1">Checking https availability…</p>
                  <p className="text-sm text-gray-400">&quot;{currentChannel.name}&quot; is listed with an http:// URL. Testing whether the same stream also answers on https before giving up.</p>
                </div>
              </div>
            ) : (
              <div className="absolute inset-0">
                {playError && (
                  <div role="alert" className="absolute inset-x-0 top-0 z-10 bg-red-900/85 border-b border-red-700 p-3 text-sm text-red-100">
                    <p>{playError} Tip: use the buttons below or open the stream URL in VLC for codecs browsers cannot decode.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => { if (currentChannel) void copyStreamUrl(currentChannel.url) }} className="rounded bg-white/15 px-2 py-1 text-xs hover:bg-white/25">{currentChannel && copiedUrl === currentChannel.url ? 'Copied!' : 'Copy stream URL'}</button>
                      {currentChannel && (
                        <a href={currentChannel.url} target="_blank" rel="noreferrer" className="rounded bg-white/15 px-2 py-1 text-xs hover:bg-white/25">Open stream in new tab</a>
                      )}
                    </div>
                  </div>
                )}
                {streamPhase === 'connecting' && (
                  <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-2">
                    <span className="rounded-full bg-gray-900/85 px-3 py-1 text-xs text-gray-200 ring-1 ring-white/10">
                      {slowStream ? 'Still waiting for this stream - it may be offline or geo-blocked. Try another channel.' : 'Connecting to stream…'}
                    </span>
                  </div>
                )}
                <div className="absolute inset-0">
                  <VideoPlayer
                    key={currentChannel.url}
                    src={relayActive
                      ? buildRelayUrl(relayTemplate, currentChannel.url)
                      : (isMixedContent(currentChannel.url) ? toHttps(currentChannel.url) : currentChannel.url)}
                    onPlaying={handlePlaying}
                    onError={handlePlayerError}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <p className="text-xl">Select a channel to start watching</p>
                <p className="text-gray-400">{channels.length > 0 ? 'Pick a channel in the list on the left - playback starts when you click it.' : 'Pick a source above or upload an M3U file.'}</p>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

export default App
