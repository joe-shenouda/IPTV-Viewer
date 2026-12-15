# IPTV-Viewer

A full-screen web TV viewer for M3U playlists. Open the page, pick one of the bundled public playlists or drop your own `.m3u` file, and start watching: channels load in a sidebar and the selected stream plays directly in the browser.

**Live demo:** https://joe-shenouda.github.io/IPTV-Viewer/

![IPTV-Viewer screenshot](screenshot.png)

## Features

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
- **`http://` channels on the https site** - every playlist entry is listed (an `http` badge marks `http://` ones). Browsers block `http://` media on an `https` page (mixed content), so when such a channel is selected the viewer first probes the `https://` version of the same URL for up to 4 seconds; if it answers, that plays. If it does not, you get a plain-language explanation with **Copy stream URL** (for VLC) and **Open http URL in new tab**. Streams that fail to load show an error banner with the likely reasons.
- **Working player with clear errors** - `src/components/VideoPlayer.tsx` plays `.m3u8` (HLS) streams by first trying the browser's built-in HLS support (no CORS restriction on media loads) and falling back to **hls.js**; other files play natively. A stream that cannot be loaded stops the spinner and shows the reason (offline, CORS-restricted server, timeout, unsupported codec) instead of sitting at "Connecting..." forever.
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

## Tech stack

| Layer | Choice |
|---|---|
| UI | React 19, TypeScript |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 (`@tailwindcss/postcss`) |
| Playback | hls.js 1.6 + native `<video>` (built-in HLS first, hls.js fallback) |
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
src/components/VideoPlayer.tsx  HLS (built-in first, then hls.js) + native playback with error reporting
src/lib/m3u.ts        Pure M3U parser (name, logo, group-title, tvg-id) + grouping helpers (unit tested)
tests/m3u.test.ts     Parser unit tests (node --test)
src/index.css         Tailwind import + base styles
vite.config.ts        Vite + React plugin config
README.md
LICENSE               MIT
```

## License

MIT - see [LICENSE](LICENSE).

Created by [Joe Shenouda](https://www.shenouda.nl) - [shenouda.nl](https://www.shenouda.nl)
