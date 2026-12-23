<?php
declare(strict_types=1);

namespace App\Net;

/** 外への HTTPS の GET。状態コード、本文（1MB まで）、Cache-Control の max-age を返す。TLS の検証は有効、リダイレクトは追わない */
final class HttpFetch
{
    public const MAX_BODY_BYTES = 1_048_576;

    /** @return \Closure(string,int):array{status:int, body:string, max_age:?int} つながらない・本文が大きすぎるときは \RuntimeException */
    public static function create(): \Closure
    {
        return extension_loaded('curl') ? self::withCurl(...) : self::withStream(...);
    }

    /** @return array{status:int, body:string, max_age:?int} */
    private static function withCurl(string $url, int $timeoutSec): array
    {
        $ch = curl_init($url);
        if ($ch === false) {
            throw new \RuntimeException('curl を初期化できません');
        }
        $body = '';
        $tooBig = false;
        /** @var list<string> $headers */
        $headers = [];
        curl_setopt_array($ch, [
            CURLOPT_TIMEOUT => $timeoutSec,
            CURLOPT_CONNECTTIMEOUT => $timeoutSec,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$headers): int {
                $headers[] = $line;
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$body, &$tooBig): int {
                if (strlen($body) + strlen($chunk) > self::MAX_BODY_BYTES) {
                    $tooBig = true;
                    return 0; // 0 を返すと転送が中止される
                }
                $body .= $chunk;
                return strlen($chunk);
            },
        ]);
        $ok = curl_exec($ch);
        if ($tooBig) {
            throw new \RuntimeException('本文が大きすぎます');
        }
        if ($ok === false) {
            throw new \RuntimeException(curl_error($ch) ?: 'curl failed');
        }
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        return ['status' => $status, 'body' => $body, 'max_age' => self::maxAge($headers)];
    }

    /** @return array{status:int, body:string, max_age:?int} */
    private static function withStream(string $url, int $timeoutSec): array
    {
        $context = stream_context_create([
            'http' => ['method' => 'GET', 'timeout' => $timeoutSec, 'ignore_errors' => true, 'follow_location' => 0, 'max_redirects' => 0],
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
        ]);
        $fp = @fopen($url, 'rb', false, $context);
        if ($fp === false) {
            throw new \RuntimeException('取得できませんでした');
        }
        try {
            stream_set_timeout($fp, $timeoutSec);
            $meta = stream_get_meta_data($fp);
            $headers = is_array($meta['wrapper_data'] ?? null) ? array_map('strval', $meta['wrapper_data']) : [];
            $body = '';
            while (!feof($fp)) {
                $chunk = fread($fp, 8192);
                if ($chunk === false || stream_get_meta_data($fp)['timed_out']) {
                    throw new \RuntimeException('読み取れませんでした');
                }
                $body .= $chunk;
                if (strlen($body) > self::MAX_BODY_BYTES) {
                    throw new \RuntimeException('本文が大きすぎます');
                }
            }
        } finally {
            fclose($fp);
        }
        $status = null;
        foreach ($headers as $h) {
            // 転送が複数の応答にまたがるときは、最後の状態行を採る
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m) === 1) {
                $status = (int) $m[1];
            }
        }
        if ($status === null) {
            throw new \RuntimeException('状態コードを読めません');
        }
        return ['status' => $status, 'body' => $body, 'max_age' => self::maxAge($headers)];
    }

    /** @param list<string> $headerLines 最初に見つかった Cache-Control の max-age（数字だけ）。無ければ null */
    public static function maxAge(array $headerLines): ?int
    {
        foreach ($headerLines as $line) {
            if (preg_match('/^cache-control\s*:(.*)$/i', trim($line), $h) !== 1) {
                continue;
            }
            if (preg_match('/(?:^|[\s,])max-age=(\d{1,9})(?:[\s,;]|$)/i', $h[1], $m) === 1) {
                return (int) $m[1];
            }
            return null;
        }
        return null;
    }
}
