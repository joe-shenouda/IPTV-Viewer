# IPTV-Viewer

**Windows desktop app:** download the desktop build from the [latest release](https://github.com/joe-shenouda/IPTV-Viewer/releases/latest) (IPTV-Viewer-Setup-1.2.0.exe installer, plus a portable IPTV-Viewer.exe). It wraps the same app in a native Tauri window using WebView2. Builds are unsigned while code-signing certificate secrets are not configured, so Windows SmartScreen may show an "Unknown publisher" warning; verify the SHA-256 against SHA256SUMS-desktop.txt.

Project page: [www.shenouda.nl/iptv-viewer](https://www.shenouda.nl/iptv-viewer/).

[![OpenSSF Scorecard](https://raw.githubusercontent.com/joe-shenouda/joe-shenouda/main/assets/badges/scorecard-IPTV-Viewer.svg)](https://securityscorecards.dev/viewer/?uri=github.com/joe-shenouda/IPTV-Viewer)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/joe-shenouda/IPTV-Viewer/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/joe-shenouda/IPTV-Viewer/actions/workflows/deploy.yml)
[![Live demo](https://img.shields.io/badge/Live%20demo-online-2ea44f?style=flat-square)](https://www.shenouda.nl/iptv-viewer/player/)

A full-screen web TV viewer for M3U playlists. Open the page, pick one of the bundled public playlists or drop your own `.m3u` file, and start watching: channels load in a sidebar and the selected stream plays directly in the browser.

**Live demo:** https://www.shenouda.nl/iptv-viewer/player/

![IPTV-Viewer Pro Broadcast Studio: 2x2 Quad Wall with Al Jazeera English, DW English and France 24 English playing](screenshot.png)

![IPTV-Viewer demo: searching channels, playing a live stream, opening the telemetry HUD and pinning channels to the Quad Wall](demo.gif)

## Features

- **2×2 Multi-View Broadcast Quad Wall (`Q`):** Pin up to 4 live streams simultaneously from the channel list, click any tile's speaker button to solo its audio, expand to full view, or persist your wall across reloads.
- **Live Stream Telemetry HUD & HLS Quality Picker:** Toggle real-time stream diagnostics (`Stats` button) showing engine (`hls.js` / native), resolution, bitrate (Mbps), buffer ahead (s), and dropped frames, plus manual HLS quality level switching when multi-variant playlists are available.
- **Sleep Timer & M3U Playlist Export:** Built-in `15m` / `30m` / `60m` auto-pause sleep timer, live Now-Playing EPG progress bar, and 1-click **Export `.m3u`** of your current filtered view or favourites for VLC/Kodi.
- **Keyboard Remote Shortcuts:** `Space` play/pause, `↑`/`↓` or `J`/`K` channel zap, `F` fullscreen, `M` mute, `P` Picture-in-Picture, `Q` Quad Wall, `/` focus search, `Esc` clear search.
- **Preloaded on open** - the viewer starts by loading the **iptv-org All Channels** playlist (about 11,500 channels), so the channel list is ready immediately without clicking anything.
- **Playlist source picker** - a dropdown lists only the **iptv-org/iptv** playlists: All Channels (`index.m3u`), Grouped by Category (`index.category.m3u`), Grouped by Country (`index.country.m3u`), Grouped by Language (`index.language.m3u`) and Movies (`categories/movies.m3u`). A link to `iptv-org/iptv` sits at the bottom of the sidebar.
- **Group navigation** - a second dropdown in the sidebar lets you pick your country (e.g. Netherlands (155)), language (e.g. Dutch (184)) or category (e.g. News (1,080)) with channel counts next to every option; Movies are grouped by country derived from each channel's `tvg-id` (e.g. United States (197)). Search, favourites and the virtualised list all work inside the selected group, and the group resets when you switch source.
- **Quick buttons** - **TV** loads iptv-org All Channels, **Movies** loads the movie category.
- **Bring your own playlist** - drag and drop (or browse) any `.m3u` file. It is read locally in your browser with `FileReader`; the file is never uploaded.
- **M3U parsing with channel metadata** - reads `#EXTINF` lines for the channel name and `tvg-logo` icon, plus the stream URL on the following line.
- **Click to play** - loading a playlist does not auto-select or auto-play a channel (that triggered the browser's `NotAllowedError: play() failed because the user didn't interact with the document first`). Clicking a channel supplies the user gesture, so `play()` is accepted; stray autoplay/abort promise rejections from the player are also caught globally.
- **Channel sidebar** - shows logos and names, highlights the active channel and lets you switch with one click. The list is virtualised, so even the full iptv-org playlist (thousands of channels) only renders about 50 rows at a time.
- **Search** - filter channels by name as you type.
- **Favourites** - star any channel; favourites are stored in `localStorage` and the **Favourites only** button filters the list to them.
- **Recently watched** - channels are added to a **Recently watched** list (last 12, stored in `localStorage`) when playback starts; toggle the button to reopen them, with a Clear recents action. Recents work even if the current playlist does not contain the channel.
- **Bring any playlist by URL** - paste an `.m3u` / `.m3u8` URL in the sidebar and click Load (the server must allow CORS). Drag and drop works anywhere on the page, and the Upload M3U button opens the file picker.
- **Installable PWA + offline shell** - a web manifest, icons and a service worker cache the app shell so the viewer can be installed as a standalone app and still opens offline (favourites and recents stay available). An offline chip appears when the browser loses connectivity.
- **XMLTV program guide (EPG)** - load an XMLTV guide URL in the sidebar under "TV guide (XMLTV EPG)"; channels match on tvg-id or name. A now/next line appears in the sidebar, the TV guide button opens the schedule overlay, and the URL is remembered.
- **Keyboard shortcuts** - Space play/pause, Up/Down previous/next channel, F full screen, M mute, "/" focus search, Escape clear search.
- **Favourites export / import** - export favourites as iptv-favourites.json and import them on another device.
- **Share a channel** - copies a link with the channel and name so opening it starts that channel directly.
- **Player controls** - in addition to native video controls, the player has Mute/Unmute, picture-in-picture (when supported) and full-screen buttons; press `/` to focus channel search and `Escape` to clear it.
- **`http://` channels on the https site** - every playlist entry is listed (an `http` badge marks `http://` ones). Browsers block `http://` media on an `https` page (mixed content), so when such a channel is selected the viewer first probes the `https://` version of the same URL for up to 4 seconds; if it answers, that plays. If it does not, you get a plain-language explanation with **Copy stream URL** (for VLC) and **Open http URL in new tab**. Streams that fail to load show an error banner with the likely reasons.
- **Working player with clear errors** - `src/components/VideoPlayer.tsx` plays `.m3u8` (HLS) streams with **hls.js** and falls back to the browser's built-in HLS when hls.js cannot load a stream (for example a server without CORS headers - media element loads are not subject to CORS); other files play natively. A stream that cannot be loaded stops the spinner and shows the reason (offline, CORS-restricted server, timeout, or a codec browsers cannot decode such as MPEG-2 audio or HEVC) instead of sitting at "Connecting..." forever.
- **HTTPS relay for http:// channels (works out of the box)** - browsers block `http://` streams on an https page, so the viewer loads `http://` channels (and any channel whose direct playback fails because of CORS, a timeout or segment errors) through a small HTTPS relay. The default relay is hosted at `https://www.shenouda.nl/iptv-relay/` (source: `relay/php/index.php`); you can switch to your own relay in the sidebar under **HTTPS relay for http:// channels** (the Cloudflare Worker in `worker/`, the PHP relay, or the local Python helper in `tools/`). The setting is stored in `localStorage`.
- **Dark, full-screen interface** built with React 19 and Tailwind CSS 4.

## Playlist sources

| Source | What it loads |
|---|---|
| iptv-org - All Channels | `https://iptv-org.github.io/iptv/index.m3u` (default, preloaded) |
| iptv-org - Grouped by Category | `https://iptv-org.github.io/iptv/index.category.m3u` |
| iptv-org - Grouped by Country | `https://iptv-org.github.io/iptv/index.country.m3u` |
| iptv-org - Grouped by Language | `https://iptv-org.github.io/iptv/index.language.m3u` |
| iptv-org - Movies | `https://iptv-org.github.io/iptv/categories/movies.m3u` |

All of these are public URLs served with `Access-Control-Allow-Origin: *`, so the browser can fetch them directly. If one becomes unreachable the status line under the search box says so and you can pick another source. The community lists that were offered earlier (imDazui/Tvlist, teleonline/listas) were removed on request.

- The M3U parser lives in `src/lib/m3u.ts` as a pure function (`parseM3U(content)`) and is covered by unit tests (`npm test`, Node's built-in test runner).
- If a playlist cannot be downloaded (offline, rate-limited) the status line under the search box says so instead of clearing the list silently.
- Browsers block `http://` media on an `https` page. The live GitHub Pages site is https, so `http://` streams cannot play there directly. How the app copes:
  - All channels stay in the list (an `http` badge marks `http://` entries). Selecting an `http://` channel probes the `https://` version for up to 4 s and plays it if it answers; otherwise it shows the copy/open fallback.
  - Run `npm run dev` (http://localhost:5173) to play `http://` streams locally without mixed-content blocking.
  - Roughly: iptv-org All Channels is ~81% https (9,339 of 11,525) and Movies ~71% https (534 of 756).

## HTTPS relay (so http:// channels also play on the live https site)

Browsers refuse to load `http://` media on an `https` page (mixed content), and a stream server that sends no `Access-Control-Allow-Origin` header cannot be read by hls.js. Both are solved by a small HTTPS relay that fetches the stream, adds CORS headers and rewrites HLS playlists so variants, keys, init segments and media segments also go through the relay.

**Default relay (no setup):** `https://www.shenouda.nl/iptv-relay/?url={url}` - a small PHP 8 script (`relay/php/index.php`) hosted on the author's DreamHost account. It allows only `http://`/`https://` GET/HEAD requests, blocks private and loopback addresses, writes no files and keeps no logs.

**What the viewer does automatically:**

- An `http://` channel is first probed on `https://`; if that fails, it is played through the relay.
- Any channel whose direct playback fails (CORS, timeout, segment errors) is retried once through the relay.
- If the relay also fails, the error banner explains why (offline, CORS, timeout, or unsupported codec).

**Use your own relay instead (optional):** expand **HTTPS relay for http:// channels** in the sidebar, paste a relay URL (`https://.../?url={url}`) and press **Save relay**; **Clear** returns to the default.

- `worker/relay.js` + `worker/wrangler.toml` - Cloudflare Worker (free plan): dashboard → Workers & Pages → Create Worker → paste `worker/relay.js` → Deploy; or `npx wrangler@latest deploy worker/relay.js --name iptv-relay --compatibility-date 2026-01-01`.
- `relay/php/index.php` - plain PHP 8 + curl for any shared host (`php -l` clean); put it in a web folder and use `https://your-host/that-folder/?url={url}`.
- `tools/local-relay.py` - runs on your own PC (`python tools/local-relay.py`): `http://127.0.0.1:8787/?url={url}`. Browsers treat loopback as trustworthy, and Chrome/Brave will ask once for permission to access your local network.

**What a relay cannot fix:** a channel whose audio or video codec the browser cannot decode. Example: 4Kids TV (`edge01.cdn.omxx.net`) uses H.264 video with **MPEG-2 audio** (MPEG-TS stream type 0x04), which Chromium-based browsers do not support - the player reports this clearly and VLC plays it. Streams that are offline or geo-blocked stay unavailable in any web player.

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19, TypeScript |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 (`@tailwindcss/postcss`) |
| Playback | hls.js 1.6 + native `<video>` (hls.js first, built-in HLS fallback) |
| File input | react-dropzone 20 |
| Icons | lucide-react |

## Getting started

Requirements: Node.js 20+ and npm.

```bash
git clone https://github.com/joe-shenouda/IPTV-Viewer.git
cd IPTV-Viewer
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle in dist/
npm run preview    # preview the production build
npm run lint       # ESLint
npm test           # unit tests for the M3U parser
```

## Deployment

Pushes to main build the app with npm run build and publish dist/ to GitHub Pages through the workflow in .github/workflows/deploy.yml.

## Usage

1. Open the app (live demo above, or `npm run dev`).
2. Click **TV** or **Movies** to load a public playlist, or click **Upload M3U** / drop a file.
3. Pick a channel in the left-hand list. Playback starts when you click it - the viewer never auto-plays on load, because browsers reject `play()` without a user gesture (`NotAllowedError`).

A playlist entry looks like this:

```text
#EXTM3U
#EXTINF:-1 tvg-logo="https://example.com/logo.png",My Channel
https://example.com/live/stream.m3u8
```

## Notes and limitations

- **No autoplay on load:** browsers block a video `play()` call that is not triggered by a user interaction (`NotAllowedError: play() failed because the user didn't interact with the document first`). After a playlist loads the player area asks you to select a channel; clicking a channel (or pressing play in the player controls) is the gesture that starts playback. `src/main.tsx` also suppresses benign `NotAllowedError` / `AbortError` rejections when sources are swapped.
- Streams come from third-party public playlists; availability, quality and legality differ per channel and change without notice. This project does not host, record or proxy any stream.
- Playback depends on the browser and the stream server: DRM-protected streams will not play, geo-blocked streams will time out, and a stream whose server does not send CORS headers (and cannot be played by the browser's native HLS) is reported as such in the error banner. Public iptv-org streams change daily - if one fails, try another channel in the list.
- The parser is line-based and expects the usual `#EXTINF` + URL pair; playlists in other formats may not import cleanly.

## Project structure

```text
index.html            Vite entry page
src/main.tsx          React bootstrap
src/App.tsx           Playlist loading, source picker, virtualised channel list, search, favourites
src/components/VideoPlayer.tsx  hls.js first, native HLS fallback, native files, codec/CORS/timeout errors
src/lib/relay.ts      HTTPS relay URL builder + validation
worker/relay.js       Cloudflare Worker HTTPS relay (CORS + HLS playlist rewriting)
worker/wrangler.toml  Worker deployment config
relay/php/index.php   Default PHP 8 relay deployed at www.shenouda.nl/iptv-relay/
tools/local-relay.py  Local Python relay helper for http://127.0.0.1:8787
src/lib/m3u.ts        Pure M3U parser (name, logo, group-title, tvg-id) + grouping helpers (unit tested)
tests/m3u.test.ts     Parser + grouping unit tests (node --test)
tests/relay.test.ts   Relay URL builder + playlist rewrite tests
src/index.css         Tailwind import + base styles
vite.config.ts        Vite + React plugin config
README.md
LICENSE               MIT
```

## Roadmap

- **Richer EPG:** a day-grid TV guide view with programme reminders on top of the now/next line.
- **Playlist management:** multiple playlist profiles, drag-to-reorder favourites and M3U export of favourites.
- **Channel health checks:** optional in-browser stream probing to flag dead channels before you click them.
- **Casting and TV mode:** Cast/AirPlay handoff where the browser supports it plus a remote-friendly big-screen mode.

## License

MIT - see [LICENSE](LICENSE).

Created by [Joe Shenouda](https://www.shenouda.nl) - [shenouda.nl](https://www.shenouda.nl)
