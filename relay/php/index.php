<?php
// IPTV-Viewer HTTPS relay - https://www.shenouda.nl/iptv-relay/?url=<encoded stream URL>
// Fetches an http:// or https:// HLS/media stream, enforces SSRF/TLS/Origin guards, adds CORS
// headers and rewrites HLS playlists so every variant, key and segment is proxied over HTTPS.
// Plain PHP 8 (curl). No dependencies, no files written, GET/HEAD only.
declare(strict_types=1);

const MAX_PLAYLIST_BYTES = 4194304;     // 4 MiB
const MAX_STREAM_BYTES = 134217728;     // 128 MiB per request
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_SECONDS = 180;
const UA = 'Mozilla/5.0 (IPTV-Viewer relay)';
const URI_ATTR = '/URI="([^"]+)"/';

const DEFAULT_ALLOWED_ORIGINS = [
    'https://joe-shenouda.github.io',
    'https://www.shenouda.nl',
    'https://shenouda.nl',
];

function relay_allowed_origins(): array {
    $env = getenv('IPTV_RELAY_ALLOWED_ORIGINS');
    if (is_string($env) && trim($env) !== '') {
        return array_values(array_filter(array_map('trim', explode(',', $env))));
    }
    return DEFAULT_ALLOWED_ORIGINS;
}

function relay_is_origin_allowed(string $origin): bool {
    if ($origin === '') return true;
    $allowed = relay_allowed_origins();
    if (in_array('*', $allowed, true)) return true;
    if (in_array($origin, $allowed, true)) return true;
    return (bool)preg_match('~^https?://(localhost|127\.0\.0\.1)(:\d+)?$~i', $origin);
}

function relay_origin(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $scheme = $https ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'www.shenouda.nl';
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/iptv-relay/index.php')), '/');
    return $scheme . '://' . $host . $dir . '/';
}

function relay_proxied(string $url, string $origin): string {
    return $origin . '?url=' . rawurlencode($url);
}

function relay_absolute(string $ref, string $base): string {
    $ref = trim($ref);
    if ($ref === '') return $ref;
    if (preg_match('~^[a-z][a-z0-9+.-]*://~i', $ref)) return $ref;
    $b = parse_url($base);
    if (!$b || empty($b['scheme']) || empty($b['host'])) return $ref;
    if (str_starts_with($ref, '//')) return $b['scheme'] . ':' . $ref;
    $origin = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if ($ref[0] === '?') return $origin . ($b['path'] ?? '/') . $ref;
    if ($ref[0] === '#') return $base . $ref;
    if ($ref[0] !== '/') {
        $dir = $b['path'] ?? '/';
        $dir = substr($dir, 0, strrpos($dir, '/') + 1);
        $ref = $dir . $ref;
    }
    $segments = [];
    foreach (explode('/', $ref) as $seg) {
        if ($seg === '..') {
            array_pop($segments);
        } elseif ($seg !== '.') {
            $segments[] = $seg;
        }
    }
    $path = implode('/', $segments);
    if ($path === '' || $path[0] !== '/') $path = '/' . $path;
    return $origin . $path;
}

function relay_rewrite_playlist(string $text, string $playlistUrl, string $origin): string {
    $lines = preg_split('/\r\n|\n|\r/', $text);
    $out = [];
    foreach ($lines as $line) {
        $trim = trim($line);
        if ($trim === '') {
            $out[] = $line;
            continue;
        }
        if ($trim[0] === '#') {
            $out[] = preg_replace_callback(URI_ATTR, function ($m) use ($playlistUrl, $origin) {
                return 'URI="' . relay_proxied(relay_absolute($m[1], $playlistUrl), $origin) . '"';
            }, $line);
        } else {
            $out[] = relay_proxied(relay_absolute($trim, $playlistUrl), $origin);
        }
    }
    return implode("\n", $out);
}

function relay_text(int $code, string $message): void {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    echo $message;
    exit;
}

function relay_is_public_ip(string $ip): bool {
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
        return false;
    }
    // Reject IPv4-mapped IPv6 addresses whose embedded IPv4 is private/reserved (e.g. ::ffff:127.0.0.1).
    $packed = @inet_pton($ip);
    if ($packed === false) return false;
    if (strlen($packed) === 16 && substr($packed, 0, 12) === "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff") {
        $v4 = @inet_ntop(substr($packed, 12, 4));
        if (!is_string($v4) || !filter_var($v4, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return false;
        }
    }
    return true;
}

/**
 * Resolve a hostname (A + AAAA) and ensure every returned IP is public.
 * Returns a single validated public IP string to pin via CURLOPT_RESOLVE, or null if blocked/unresolvable.
 */
function relay_resolve_public_ip(string $host): ?string {
    $host = strtolower(trim($host, '[]'));
    if (
        $host === ''
        || $host === 'localhost'
        || str_ends_with($host, '.localhost')
        || str_ends_with($host, '.local')
        || str_ends_with($host, '.internal')
    ) {
        return null;
    }
    $ips = [];
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $ips[] = $host;
    } else {
        $records = @dns_get_record($host, DNS_A | DNS_AAAA);
        if (is_array($records)) {
            foreach ($records as $rec) {
                if (!empty($rec['ip'])) $ips[] = $rec['ip'];
                if (!empty($rec['ipv6'])) $ips[] = $rec['ipv6'];
            }
        }
        if (empty($ips)) {
            $v4 = @gethostbynamel($host);
            if (is_array($v4)) $ips = array_merge($ips, $v4);
        }
    }
    if (empty($ips)) return null;
    foreach ($ips as $ip) {
        if (!relay_is_public_ip($ip)) return null;
    }
    return $ips[0];
}

function relay_is_allowed_media_type(string $ctype, string $url, string $head): bool {
    $ct = strtolower(trim(explode(';', $ctype)[0]));
    if ($ct === '' || str_starts_with($ct, 'video/') || str_starts_with($ct, 'audio/')) return true;
    if (str_contains($ct, 'mpegurl') || $ct === 'application/octet-stream' || $ct === 'binary/octet-stream' || $ct === 'application/mp2t') {
        return true;
    }
    if (preg_match('~\.(m3u8?|ts|m4s|mp4|aac|mp3|key)($|\?)~i', $url)) return true;
    if (str_starts_with(ltrim($head), '#EXTM3U')) return true;
    return false;
}

$reqOrigin = isset($_SERVER['HTTP_ORIGIN']) ? trim((string)$_SERVER['HTTP_ORIGIN']) : '';
if (!relay_is_origin_allowed($reqOrigin)) {
    relay_text(403, 'Origin is not allowed by this relay');
}
if ($reqOrigin !== '') {
    header('Access-Control-Allow-Origin: ' . $reqOrigin);
    header('Vary: Origin');
}
header('Access-Control-Allow-Methods: GET, HEAD, OPTIONS');
header('Access-Control-Allow-Headers: Range, Accept, Content-Type');
header('Access-Control-Expose-Headers: content-type, content-length, content-range, accept-ranges');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($method !== 'GET' && $method !== 'HEAD') {
    relay_text(405, 'Method not allowed');
}

$origin = relay_origin();

if (isset($_GET['health'])) {
    header('Content-Type: application/json');
    echo '{"ok":true,"service":"iptv-relay"}';
    exit;
}

$target = isset($_GET['url']) ? trim((string)$_GET['url']) : '';
if ($target === '') {
    relay_text(400, 'Missing url parameter. Use /iptv-relay/?url=<encoded stream URL>');
}

$reqHeaders = ['User-Agent: ' . UA, 'Accept: */*'];
if (!empty($_SERVER['HTTP_RANGE'])) {
    $reqHeaders[] = 'Range: ' . $_SERVER['HTTP_RANGE'];
}

// Validate initial target and follow up to MAX_REDIRECTS manually so every hop is SSRF-checked & IP-pinned.
$currentUrl = $target;
$state = null;
$err = '';

for ($hop = 0; $hop <= MAX_REDIRECTS; $hop++) {
    $parts = parse_url($currentUrl);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
        relay_text(400, 'Invalid url parameter');
    }
    $scheme = strtolower($parts['scheme']);
    if ($scheme !== 'http' && $scheme !== 'https') {
        relay_text(400, 'Only http:// and https:// URLs are allowed');
    }
    $host = strtolower(trim($parts['host'], '[]'));
    $port = isset($parts['port']) ? (int)$parts['port'] : ($scheme === 'https' ? 443 : 80);
    $pinnedIp = relay_resolve_public_ip($host);
    if ($pinnedIp === null) {
        relay_text(403, 'Private, loopback, or unresolvable addresses are not allowed');
    }

    $state = [
        'status' => 200,
        'headers' => [],
        'buf' => '',
        'mode' => null,
        'sent' => false,
        'bytes' => 0,
        'rejected_mime' => false,
    ];

    $ch = curl_init($currentUrl);
    $resolveEntry = $host . ':' . $port . ':' . (str_contains($pinnedIp, ':') ? '[' . $pinnedIp . ']' : $pinnedIp);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_RESOLVE => [$resolveEntry],
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => REQUEST_TIMEOUT_SECONDS,
        CURLOPT_LOW_SPEED_LIMIT => 1,
        CURLOPT_LOW_SPEED_TIME => 25,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER => $reqHeaders,
        CURLOPT_NOBODY => ($method === 'HEAD'),
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$state) {
            $len = strlen($line);
            $trim = trim($line);
            if (preg_match('~^HTTP/\S+\s+(\d{3})~', $trim, $m)) {
                $state['status'] = (int)$m[1];
                $state['headers'] = [];
            } elseif (strpos($trim, ':') !== false) {
                [$k, $v] = explode(':', $trim, 2);
                $state['headers'][strtolower(trim($k))] = trim($v);
            }
            return $len;
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$state, $currentUrl, $method) {
            $len = strlen($chunk);
            if (in_array($state['status'], [301, 302, 303, 307, 308], true) && !empty($state['headers']['location'])) {
                return $len;
            }
            if ($state['mode'] === null) {
                $ctype = strtolower($state['headers']['content-type'] ?? '');
                $head = ltrim(substr($chunk, 0, 64));
                if (!relay_is_allowed_media_type($ctype, $currentUrl, $head)) {
                    $state['rejected_mime'] = true;
                    return 0;
                }
                $looksPlaylist = str_contains($ctype, 'mpegurl')
                    || (bool)preg_match('~\.m3u8?($|\?)~i', $currentUrl)
                    || str_starts_with($head, '#EXTM3U');
                $state['mode'] = $looksPlaylist ? 'playlist' : 'stream';
            }
            if ($state['mode'] === 'playlist') {
                if (strlen($state['buf']) + $len > MAX_PLAYLIST_BYTES) return 0;
                $state['buf'] .= $chunk;
                return $len;
            }
            if ($state['bytes'] + $len > MAX_STREAM_BYTES) return 0;
            $state['bytes'] += $len;
            if (!$state['sent']) {
                $state['sent'] = true;
                http_response_code($state['status']);
                $ctype = $state['headers']['content-type'] ?? 'application/octet-stream';
                header('Content-Type: ' . $ctype);
                foreach (['content-range', 'accept-ranges', 'cache-control'] as $h) {
                    if (!empty($state['headers'][$h])) header(ucwords($h, '-') . ': ' . $state['headers'][$h]);
                }
                $clen = $state['headers']['content-length'] ?? '';
                $enc = strtolower($state['headers']['content-encoding'] ?? '');
                if ($clen !== '' && $enc === '') header('Content-Length: ' . $clen);
                while (ob_get_level() > 0) { ob_end_clean(); }
                if ($method === 'HEAD') return 0;
            }
            echo $chunk;
            flush();
            return $len;
        },
    ]);
    curl_exec($ch);
    $err = curl_error($ch);
    curl_close($ch);

    if (in_array($state['status'], [301, 302, 303, 307, 308], true) && !empty($state['headers']['location'])) {
        if ($hop === MAX_REDIRECTS) {
            relay_text(502, 'Too many upstream redirects');
        }
        $currentUrl = relay_absolute($state['headers']['location'], $currentUrl);
        continue;
    }
    break;
}

if ($state['rejected_mime']) {
    relay_text(415, 'Upstream response is not an allowed HLS playlist or media stream');
}

if ($state['mode'] === 'playlist') {
    $text = $state['buf'];
    if ($err !== '' && $text === '') {
        relay_text(502, 'Upstream request failed: ' . $err);
    }
    if (str_starts_with(ltrim($text), '#EXTM3U')) {
        $rewritten = relay_rewrite_playlist($text, $currentUrl, $origin);
        http_response_code(200);
        header('Content-Type: application/vnd.apple.mpegurl');
        header('Cache-Control: no-cache');
        header('Content-Length: ' . strlen($rewritten));
        if ($method !== 'HEAD') echo $rewritten;
    } else {
        http_response_code($state['status']);
        header('Content-Type: ' . ($state['headers']['content-type'] ?? 'text/plain; charset=utf-8'));
        header('Content-Length: ' . strlen($text));
        if ($method !== 'HEAD') echo $text;
    }
    exit;
}

if ($state['mode'] === null) {
    relay_text(502, $err !== '' ? ('Upstream request failed: ' . $err) : 'Empty upstream response');
}
