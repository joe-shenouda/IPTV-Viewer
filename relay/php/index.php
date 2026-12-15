<?php
// IPTV-Viewer HTTPS relay - https://www.shenouda.nl/iptv-relay/?url=<encoded stream URL>
// Fetches an http:// or https:// stream, adds CORS headers and rewrites HLS playlists so every
// variant, key and segment is also fetched through this relay over HTTPS.
// Plain PHP 8 (curl). No dependencies, no files written, GET/HEAD only.
declare(strict_types=1);

const MAX_PLAYLIST_BYTES = 4194304;
const UA = 'Mozilla/5.0 (IPTV-Viewer relay)';
const URI_ATTR = '/URI="([^"]+)"/';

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

function relay_is_private_host(string $host): bool {
    $host = strtolower(trim($host, '[]'));
    if ($host === 'localhost' || str_ends_with($host, '.localhost') || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
        return true;
    }
    $ips = [];
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $ips[] = $host;
    } else {
        $v4 = @gethostbynamel($host);
        if (is_array($v4)) $ips = array_merge($ips, $v4);
    }
    foreach ($ips as $ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            return true;
        }
    }
    return false;
}

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, HEAD, OPTIONS');
header('Access-Control-Allow-Headers: *');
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
$parts = parse_url($target);
if (!$parts || empty($parts['scheme']) || empty($parts['host'])) {
    relay_text(400, 'Invalid url parameter');
}
$scheme = strtolower($parts['scheme']);
if ($scheme !== 'http' && $scheme !== 'https') {
    relay_text(400, 'Only http:// and https:// URLs are allowed');
}
if (relay_is_private_host($parts['host'])) {
    relay_text(403, 'Private or loopback addresses are not allowed');
}

$state = [
    'status' => 200,
    'headers' => [],
    'buf' => '',
    'mode' => null,
    'playlist' => false,
    'sent' => false,
];

$ch = curl_init($target);
$reqHeaders = ['User-Agent: ' . UA, 'Accept: */*'];
if (!empty($_SERVER['HTTP_RANGE'])) {
    $reqHeaders[] = 'Range: ' . $_SERVER['HTTP_RANGE'];
}
curl_setopt_array($ch, [
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS => 5,
    CURLOPT_CONNECTTIMEOUT => 8,
    CURLOPT_TIMEOUT => 0,
    CURLOPT_LOW_SPEED_LIMIT => 1,
    CURLOPT_LOW_SPEED_TIME => 25,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_SSL_VERIFYHOST => 0,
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
    CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$state, $origin, $method) {
        $len = strlen($chunk);
        if ($state['mode'] === null) {
            $ctype = strtolower($state['headers']['content-type'] ?? '');
            $head = ltrim(substr($chunk, 0, 64));
            $url = curl_getinfo($ch, CURLINFO_EFFECTIVE_URL) ?: '';
            $looksPlaylist = str_contains($ctype, 'mpegurl')
                || (bool)preg_match('~\.m3u8?($|\?)~i', $url)
                || str_starts_with($head, '#EXTM3U');
            if ($looksPlaylist) {
                $state['mode'] = 'playlist';
            } else {
                $state['mode'] = 'stream';
            }
        }
        if ($state['mode'] === 'playlist') {
            if (strlen($state['buf']) + $len > MAX_PLAYLIST_BYTES) return 0;
            $state['buf'] .= $chunk;
            return $len;
        }
        // stream mode: send headers with the first chunk, then stream through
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
$effective = curl_getinfo($ch, CURLINFO_EFFECTIVE_URL) ?: $target;
curl_close($ch);

if ($state['mode'] === 'playlist') {
    $text = $state['buf'];
    if ($err !== '' && $text === '') {
        relay_text(502, 'Upstream request failed: ' . $err);
    }
    if (str_starts_with(ltrim($text), '#EXTM3U')) {
        $rewritten = relay_rewrite_playlist($text, $effective, $origin);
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
