<?php
declare(strict_types=1);

namespace App\Auth;

/** Google の公開鍵（JWKS）。ファイルにキャッシュする */
final class GoogleKeys
{
    public const URL = 'https://www.googleapis.com/oauth2/v3/certs';
    public const MIN_REFRESH_SECONDS = 60;
    private const DEFAULT_MAX_AGE = 3600;
    private const CAP_MAX_AGE = 86400;
    private const TIMEOUT_SECONDS = 5;

    /** @param \Closure(string,int):array{status:int, body:string, max_age:?int} $fetch */
    public function __construct(
        private readonly \Closure $fetch,
        private readonly string $cacheFile,
        private readonly \Closure $clock,
    ) {
    }

    /** @return array{keys: list<array<string,mixed>>} */
    public function get(): array
    {
        $cache = $this->readCache();
        if ($cache !== null && $this->now() < $cache['expires_at'] && $cache['fetched_at'] <= $this->now()) {
            return $cache['jwks'];
        }
        return $this->fetchOrFallback($cache);
    }

    /** 前回の取得から 60 秒たっていなければ、取りにいかない
     * @return array{keys: list<array<string,mixed>>}
     */
    public function refresh(): array
    {
        $cache = $this->readCache();
        if ($cache !== null) {
            $age = $this->now() - $cache['fetched_at'];
            if ($age >= 0 && $age < self::MIN_REFRESH_SECONDS) {
                return $cache['jwks'];
            }
        }
        return $this->fetchOrFallback($cache);
    }

    private function now(): int
    {
        return ($this->clock)()->getTimestamp();
    }

    /**
     * @param array{fetched_at:int, expires_at:int, jwks:array{keys: list<array<string,mixed>>}}|null $cache
     * @return array{keys: list<array<string,mixed>>}
     */
    private function fetchOrFallback(?array $cache): array
    {
        try {
            $res = ($this->fetch)(self::URL, self::TIMEOUT_SECONDS);
            if ($res['status'] !== 200) {
                throw new \RuntimeException('状態コード ' . $res['status']);
            }
            $jwks = json_decode($res['body'], true);
            if (!is_array($jwks) || !isset($jwks['keys']) || !is_array($jwks['keys']) || $jwks['keys'] === []) {
                throw new \RuntimeException('鍵の一覧を読めません');
            }
        } catch (\Throwable $e) {
            error_log('GoogleKeys: 取得に失敗: ' . get_class($e) . ': ' . $e->getMessage());
            if ($cache !== null) {
                return $cache['jwks'];
            }
            throw new KeysUnavailable('Google の公開鍵を取得できません');
        }
        $maxAge = $res['max_age'] ?? 0;
        if ($maxAge <= 0) {
            $maxAge = self::DEFAULT_MAX_AGE;
        }
        $maxAge = min($maxAge, self::CAP_MAX_AGE);
        $now = $this->now();
        $this->writeCache(['fetched_at' => $now, 'expires_at' => $now + $maxAge, 'jwks' => $jwks]);
        /** @var array{keys: list<array<string,mixed>>} $jwks */
        return $jwks;
    }

    /** @return array{fetched_at:int, expires_at:int, jwks:array{keys: list<array<string,mixed>>}}|null */
    private function readCache(): ?array
    {
        $raw = @file_get_contents($this->cacheFile);
        if ($raw === false) {
            return null;
        }
        $d = json_decode($raw, true);
        if (
            !is_array($d)
            || !isset($d['fetched_at'], $d['expires_at'], $d['jwks'])
            || !is_int($d['fetched_at']) || !is_int($d['expires_at'])
            || !is_array($d['jwks']) || !isset($d['jwks']['keys']) || !is_array($d['jwks']['keys']) || $d['jwks']['keys'] === []
            || $d['expires_at'] > $d['fetched_at'] + self::CAP_MAX_AGE
        ) {
            return null;
        }
        /** @var array{fetched_at:int, expires_at:int, jwks:array{keys: list<array<string,mixed>>}} $d */
        return $d;
    }

    /** @param array<string,mixed> $data 一時ファイルに書いてから rename（権限は 600） */
    private function writeCache(array $data): void
    {
        $dir = dirname($this->cacheFile);
        $tmp = @tempnam($dir, 'gkeys');
        if ($tmp === false) {
            error_log('GoogleKeys: キャッシュの一時ファイルを作れません');
            return;
        }
        $ok = @chmod($tmp, 0600)
            && @file_put_contents($tmp, json_encode($data, JSON_THROW_ON_ERROR)) !== false
            && @rename($tmp, $this->cacheFile);
        if (!$ok) {
            @unlink($tmp);
            error_log('GoogleKeys: キャッシュを書けません');
        }
    }
}
