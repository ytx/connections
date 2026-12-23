<?php
declare(strict_types=1);

namespace App\Ops;

/** 外への HTTPS の取得。TLS の検証は有効のまま */
final class HttpGet
{
    /** @return \Closure(string,int):int 状態コードを返す。つながらないときは例外 */
    public static function create(): \Closure
    {
        return extension_loaded('curl') ? self::withCurl(...) : self::withStream(...);
    }

    private static function withCurl(string $url, int $timeoutSec): int
    {
        $ch = curl_init($url);
        if ($ch === false) {
            throw new \RuntimeException('curl を初期化できません');
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_CONNECTTIMEOUT => $timeoutSec,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => false,
        ]);
        if (curl_exec($ch) === false) {
            throw new \RuntimeException(curl_error($ch) ?: 'curl failed');
        }
        return (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    }

    private static function withStream(string $url, int $timeoutSec): int
    {
        $context = stream_context_create([
            'http' => ['method' => 'GET', 'timeout' => $timeoutSec, 'ignore_errors' => true, 'follow_location' => 0, 'max_redirects' => 0],
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
        ]);
        $body = @file_get_contents($url, false, $context);
        $headers = function_exists('http_get_last_response_headers')
            ? http_get_last_response_headers()
            : ($http_response_header ?? null);
        if ($body === false && $headers === null) {
            throw new \RuntimeException('取得できませんでした');
        }
        if (is_array($headers) && isset($headers[0]) && preg_match('#^HTTP/\S+\s+(\d{3})#', $headers[0], $m) === 1) {
            return (int) $m[1];
        }
        throw new \RuntimeException('状態コードを読めません');
    }
}
