import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import ReactPlayer from 'react-player'
import { Tv, Upload, Film, Star, Search, AlertTriangle, ExternalLink } from 'lucide-react'
import { parseM3U, type Channel } from './lib/m3u'

const FAVORITES_KEY = 'iptv-favorites-v1'
const ITEM_HEIGHT = 52
const RENDER_WINDOW = 50

interface PlaylistSource {
  id: string
  group: string
  label: string
  url: string
}

const SOURCES: PlaylistSource[] = [
  { id: 'all', group: 'iptv-org', label: 'All Channels', url: 'https://iptv-org.github.io/iptv/index.m3u' },
  { id: 'category', group: 'iptv-org', label: 'Grouped by Category', url: 'https://iptv-org.github.io/iptv/index.category.m3u' },
  { id: 'country', group: 'iptv-org', label: 'Grouped by Country', url: 'https://iptv-org.github.io/iptv/index.country.m3u' },
  { id: 'language', group: 'iptv-org', label: 'Grouped by Language', url: 'https://iptv-org.github.io/iptv/index.language.m3u' },
  { id: 'movies', group: 'iptv-org', label: 'Movies', url: 'https://iptv-org.github.io/iptv/categories/movies.m3u' },
  { id: 'dazui-china', group: 'Community lists', label: 'imDazui/Tvlist - China', url: 'https://raw.githubusercontent.com/imDazui/Tvlist-awesome-m3u-m3u8/master/m3u/china.m3u' },
  { id: 'dazui-cctv', group: 'Community lists', label: 'imDazui/Tvlist - CCTV', url: 'https://raw.githubusercontent.com/imDazui/Tvlist-awesome-m3u-m3u8/master/m3u/CCTV.m3u' },
  { id: 'dazui-mytv', group: 'Community lists', label: 'imDazui/Tvlist - MyTVlist', url: 'https://raw.githubusercontent.com/imDazui/Tvlist-awesome-m3u-m3u8/master/m3u/MyTVlist.m3u8' },
  { id: 'dazui-3100', group: 'Community lists', label: 'imDazui/Tvlist - 3100 sources', url: 'https://raw.githubusercontent.com/imDazui/Tvlist-awesome-m3u-m3u8/master/m3u/' + encodeURIComponent('3100个全部有效.m3u8') },
  { id: 'teleonline', group: 'Community lists', label: 'teleonline/listas - Spanish FTA (tv.m3u8)', url: 'https://raw.githubusercontent.com/teleonline/listas/main/tv.m3u8' },
]

const DEFAULT_SOURCE = SOURCES[0]
const SOURCE_GROUPS = ['iptv-org', 'Community lists']
const REPO_LINKS = [
  { label: 'iptv-org/iptv', url: 'https://github.com/iptv-org/iptv' },
  { label: 'imDazui/Tvlist', url: 'https://github.com/imDazui/Tvlist-awesome-m3u-m3u8' },
  { label: 'dongyubin/IPTV', url: 'https://github.com/dongyubin/IPTV' },
  { label: 'teleonline/listas', url: 'https://github.com/teleonline/listas' },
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
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavorites())
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [playError, setPlayError] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [httpsOnly, setHttpsOnly] = useState<boolean>(() => typeof window !== 'undefined' && window.location.protocol === 'https:')
  const [copiedUrl, setCopiedUrl] = useState('')
  const [blockedMixed, setBlockedMixed] = useState(false)
  const [probedOk, setProbedOk] = useState('')
  const [streamPhase, setStreamPhase] = useState<'idle' | 'connecting' | 'playing'>('idle')
  const [slowStream, setSlowStream] = useState(false)
  const probeSeq = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)

  // Selecting a channel: for http:// streams on an https page, first probe whether the same stream answers on https://.
  const activateChannel = useCallback((channel: Channel | null) => {
    setCurrentChannel(channel)
    setPlayError('')
    setCopiedUrl('')
    setBlockedMixed(false)
    setProbedOk('')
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
      if (ok) setProbedOk(channel.url)
      else setBlockedMixed(true)
    })()
  }, [])

  const processM3UContent = useCallback((content: string, sourceLabel: string) => {
    const newChannels = parseM3U(content)
    setChannels(newChannels)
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
      processM3UContent(content, file.name)
    }
    reader.readAsText(file)
  }, [processM3UContent])

  const { getRootProps, getInputProps } = useDropzone({ onDrop, accept: { 'audio/x-mpegurl': ['.m3u', '.m3u8'], 'application/vnd.apple.mpegurl': ['.m3u8'], 'text/plain': ['.m3u', '.m3u8'] } })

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return channels.filter((c) => {
      if (httpsOnly && isInsecureUrl(c.url)) return false
      if (favoritesOnly && !favorites.has(c.url)) return false
      if (q && !c.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [channels, favorites, favoritesOnly, httpsOnly, search])

  const insecureCount = useMemo(() => channels.filter((c) => isInsecureUrl(c.url)).length, [channels])

  const total = filtered.length
  const start = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - 5)
  const visible = filtered.slice(start, start + RENDER_WINDOW)

  const selectChannel = (channel: Channel) => {
    activateChannel(channel)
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
    <div className="flex flex-col h-screen bg-gray-900 text-white">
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
            className="bg-green-500 hover:bg-green-600 px-4 py-2 rounded flex items-center"
          >
            <Tv className="mr-2" /> TV
          </button>
          <button
            onClick={() => { setSourceId('movies'); void loadSource(SOURCES.find((s) => s.id === 'movies') as PlaylistSource) }}
            className="bg-red-500 hover:bg-red-600 px-4 py-2 rounded flex items-center"
          >
            <Film className="mr-2" /> Movies
          </button>
          <div {...getRootProps()} className="cursor-pointer">
            <input {...getInputProps()} />
            <button className="bg-blue-500 hover:bg-blue-600 px-4 py-2 rounded flex items-center">
              <Upload className="mr-2" /> Upload M3U
            </button>
          </div>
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
                value={search}
                onChange={(e) => { setSearch(e.target.value); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                placeholder="Search channels"
                aria-label="Search channels"
                className="w-full pl-8 pr-2 py-1.5 rounded bg-gray-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { setFavoritesOnly((v) => !v); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                aria-pressed={favoritesOnly}
                className={'flex items-center text-xs px-2 py-1 rounded ' + (favoritesOnly ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600')}
              >
                <Star className="w-3 h-3 mr-1" /> Favourites only ({favorites.size})
              </button>
              <button
                type="button"
                onClick={() => { setHttpsOnly((v) => !v); resetScroll(); if (listRef.current) listRef.current.scrollTop = 0 }}
                aria-pressed={httpsOnly}
                title="Hide channels that use plain http:// because browsers block them on an https page"
                className={'text-xs px-2 py-1 rounded ' + (httpsOnly ? 'bg-emerald-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600')}
              >
                HTTPS only
              </button>
            </div>
            {httpsOnly && insecureCount > 0 && (
              <p className="text-[11px] text-amber-300/90">Hiding {insecureCount.toLocaleString()} http:// channel(s) that browsers block on an https page.</p>
            )}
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
                {channels.length === 0 ? 'No playlist loaded yet. Pick a source above or upload an M3U file.' : 'No channels match this filter.'}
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
                        {!httpsOnly && isInsecureUrl(channel.url) && (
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
          <div className="p-2 border-t border-gray-700 text-[11px] text-gray-400">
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
        <div className="w-3/4 relative bg-black">
          {currentChannel ? (
            isMixedContent(currentChannel.url) && blockedMixed ? (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-lg">
                  <AlertTriangle className="mx-auto mb-3 w-10 h-10 text-yellow-400" />
                  <p className="text-xl font-semibold mb-2">This stream is only available over http://</p>
                  <p className="text-gray-400 text-sm">
                    &quot;{currentChannel.name}&quot; points to a plain http:// URL. Browsers block http streams on an https page (mixed content), and the stream did not answer on https either.
                    Pick another channel (turn on <strong>HTTPS only</strong> to hide these), or copy the URL into VLC, which is not limited by the browser.
                  </p>
                  <p className="text-gray-500 text-xs mt-2 break-all">{currentChannel.url}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => { void copyStreamUrl(currentChannel.url) }}
                      className="rounded-lg bg-blue-500 hover:bg-blue-600 px-3 py-1.5 text-sm"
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
            ) : isMixedContent(currentChannel.url) && probedOk !== currentChannel.url ? (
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
                    {playError}
                  </div>
                )}
                {streamPhase === 'connecting' && (
                  <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center p-2">
                    <span className="rounded-full bg-gray-900/85 px-3 py-1 text-xs text-gray-200 ring-1 ring-white/10">
                      {slowStream ? 'Still waiting for this stream - it may be offline or geo-blocked. Try another channel.' : 'Connecting to stream…'}
                    </span>
                  </div>
                )}
                <ReactPlayer
                  url={isMixedContent(currentChannel.url) ? toHttps(currentChannel.url) : currentChannel.url}
                  playing
                  controls
                  width="100%"
                  height="100%"
                  onPlaying={() => setStreamPhase('playing')}
                  onError={() => {
                    setStreamPhase('idle')
                    if (isMixedContent(currentChannel.url)) setBlockedMixed(true)
                    else setPlayError('This stream could not be loaded. It may be offline, geo-blocked, or use a codec or DRM the browser cannot play.')
                  }}
                />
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
