#!/usr/bin/env python3
"""Local HTTP relay for IPTV-Viewer (stdlib + requests).

Runs on http://127.0.0.1:8787 and lets the https viewer on GitHub Pages play http:// streams
(browsers treat loopback as trustworthy). It fetches the stream, adds CORS headers and rewrites
HLS playlists so variants, keys and segments also go through the relay.

Start:  python tools/local-relay.py            (optional: --port 8787)
"""
import argparse
import re
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import requests
except ImportError:
    sys.exit("This helper needs the requests package: python -m pip install requests")

RELAY_BASE = "http://127.0.0.1:8787/"
UA = "Mozilla/5.0 (IPTV-Viewer local relay)"
HOP = {"content-length", "transfer-encoding", "connection", "content-encoding", "keep-alive"}
URI_ATTR = re.compile(r'URI="([^"]+)"')


def safe_header_value(value):
    """Strip control characters from an upstream header value before forwarding it."""
    return re.sub(r"[\r\n]+", " ", str(value)).strip()


def proxied(url: str, relay_origin: str) -> str:
    return relay_origin + "/?url=" + urllib.parse.quote(url, safe="")


def resolve(ref: str, base: str) -> str:
    return urllib.parse.urljoin(base, ref)


def rewrite_playlist(text: str, playlist_url: str, relay_origin: str) -> str:
    out = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            out.append(line)
        elif stripped.startswith("#"):
            out.append(URI_ATTR.sub(lambda m: 'URI="' + proxied(resolve(m.group(1), playlist_url), relay_origin) + '"', line))
        else:
            out.append(proxied(resolve(stripped, playlist_url), relay_origin))
    return "\n".join(out)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    relay_origin = "http://127.0.0.1:8787"

    def log_message(self, *args):
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.do_GET(head_only=True)

    def do_GET(self, head_only=False):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/health":
            body = b'{"ok":true,"service":"iptv-local-relay"}'
            self.send_response(200)
            self.cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if not head_only:
                self.wfile.write(body)
            return
        params = urllib.parse.parse_qs(parsed.query)
        target = params.get("url", [""])[0]
        if not target:
            self.simple(400, "Missing url parameter: /?url=<encoded stream URL>")
            return
        if not target.lower().startswith(("http://", "https://")):
            self.simple(400, "Only http:// and https:// URLs are allowed")
            return
        headers = {"User-Agent": UA, "Accept": "*/*"}
        rng = self.headers.get("Range")
        if rng:
            headers["Range"] = rng
        try:
            upstream = requests.get(target, headers=headers, stream=True, timeout=(8, 25), allow_redirects=True)
        except Exception as exc:
            self.simple(502, "Upstream request failed: " + str(exc))
            return
        ctype = upstream.headers.get("Content-Type", "").lower()
        looks_playlist = ("mpegurl" in ctype) or bool(re.search(r"\.m3u8?($|\?)", target))
        if looks_playlist and not head_only:
            text = upstream.text
            if text.lstrip().startswith("#EXTM3U"):
                rewritten = rewrite_playlist(text, upstream.url or target, self.relay_origin)
                body = rewritten.encode("utf-8")
                self.send_response(200)
                self.cors()
                self.send_header("Content-Type", "application/vnd.apple.mpegurl")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            body = text.encode("utf-8")
            self.send_response(upstream.status_code)
            self.cors()
            self.send_header("Content-Type", safe_header_value(ctype or "text/plain; charset=utf-8"))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(upstream.status_code)
        self.cors()
        for name in ("content-type", "content-range", "accept-ranges", "cache-control"):
            value = upstream.headers.get(name)
            if value:
                self.send_header(name, safe_header_value(value))
        length = upstream.headers.get("Content-Length")
        if length and length.isdigit() and not upstream.headers.get("Content-Encoding"):
            self.send_header("Content-Length", length)
            chunked = False
        else:
            self.send_header("Transfer-Encoding", "chunked")
            chunked = True
        self.end_headers()
        if head_only:
            return
        try:
            for chunk in upstream.iter_content(65536):
                if not chunk:
                    continue
                if chunked:
                    self.wfile.write(("%x\r\n" % len(chunk)).encode() + chunk + b"\r\n")
                else:
                    self.wfile.write(chunk)
            if chunked:
                self.wfile.write(b"0\r\n\r\n")
        except Exception:
            pass
        finally:
            upstream.close()

    def simple(self, code, message):
        body = message.encode("utf-8")
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    ap = argparse.ArgumentParser(description="Local HTTP relay for the IPTV-Viewer web app")
    ap.add_argument("--port", type=int, default=8787)
    args = ap.parse_args()
    Handler.relay_origin = "http://127.0.0.1:%d" % args.port
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print("IPTV local relay running on http://127.0.0.1:%d  (Ctrl+C to stop)" % args.port, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
