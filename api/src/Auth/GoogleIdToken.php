<?php
declare(strict_types=1);

namespace App\Auth;

use Firebase\JWT\BeforeValidException;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Firebase\JWT\SignatureInvalidException;

/** Google の ID トークン（JWT）の検証。迷ったら断る */
final class GoogleIdToken
{
    private const MAX_LENGTH = 4096;
    private const LEEWAY_SECONDS = 30;
    private const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

    public function __construct(
        private readonly GoogleKeys $keys,
        private readonly string $clientId,
        private readonly \Closure $clock,
    ) {
    }

    /**
     * @return array{sub:string, email:string, name:string, picture:?string}
     * @throws InvalidIdToken
     * @throws KeysUnavailable
     */
    public function verify(string $jwt): array
    {
        if ($this->clientId === '') {
            throw new InvalidIdToken('クライアント ID が設定されていません');
        }
        // (1) 長さと形
        if (strlen($jwt) > self::MAX_LENGTH) {
            throw new InvalidIdToken('トークンが長すぎます');
        }
        $parts = explode('.', $jwt);
        if (count($parts) !== 3 || $parts[0] === '' || $parts[1] === '' || $parts[2] === '') {
            throw new InvalidIdToken('トークンの形が違います');
        }
        // 3 つの部分とも base64url の文字だけ（ライブラリは寛容に読むので、署名や中身に紛れた文字をここで断る）
        foreach ($parts as $part) {
            if (preg_match('/\A[A-Za-z0-9_-]+\z/', $part) !== 1) {
                throw new InvalidIdToken('トークンの形が違います');
            }
        }
        // (2) ヘッダ
        $header = self::decodeObject($parts[0]);
        if ($header === null) {
            throw new InvalidIdToken('ヘッダを読めません');
        }
        // (3) alg
        if (($header['alg'] ?? null) !== 'RS256') {
            throw new InvalidIdToken('アルゴリズムが違います');
        }
        // (4) kid
        $kid = $header['kid'] ?? null;
        if (!is_string($kid) || $kid === '' || strlen($kid) > 256) {
            throw new InvalidIdToken('kid がありません');
        }
        // (5) 鍵。手元に無ければ、取り直しを 1 回だけ
        $entry = self::findKey($this->keys->get(), $kid) ?? self::findKey($this->keys->refresh(), $kid);
        if ($entry === null) {
            throw new InvalidIdToken('知らない鍵です');
        }
        // (6) 署名と期限
        $claims = $this->decode($jwt, $entry);
        // (7) 中身
        return $this->checkClaims($claims);
    }

    /** @param array<string,mixed> $jwks @return array<string,mixed>|null */
    private static function findKey(array $jwks, string $kid): ?array
    {
        foreach ($jwks['keys'] ?? [] as $k) {
            if (is_array($k) && ($k['kid'] ?? null) === $kid && ($k['kty'] ?? null) === 'RSA' && ($k['alg'] ?? 'RS256') === 'RS256') {
                return $k;
            }
        }
        return null;
    }

    /** @param array<string,mixed> $entry */
    private function decode(string $jwt, array $entry): \stdClass
    {
        $prevTimestamp = JWT::$timestamp;
        $prevLeeway = JWT::$leeway;
        try {
            JWT::$timestamp = ($this->clock)()->getTimestamp();
            JWT::$leeway = self::LEEWAY_SECONDS;
            $keySet = JWK::parseKeySet(['keys' => [$entry]], 'RS256');
            return JWT::decode($jwt, $keySet);
        } catch (SignatureInvalidException | ExpiredException | BeforeValidException $e) {
            // 想定内の断り。誰でも起こせるので、ログに書かない（ログの大きさに上限が無い）
            throw new InvalidIdToken('署名または期限が正しくありません');
        } catch (\Throwable $e) {
            // トークンの中身は書かない（ライブラリのメッセージには入らない）
            error_log('GoogleIdToken: 検証に失敗: ' . get_class($e) . ': ' . $e->getMessage());
            throw new InvalidIdToken('署名または期限が正しくありません');
        } finally {
            JWT::$timestamp = $prevTimestamp;
            JWT::$leeway = $prevLeeway;
        }
    }

    /** @return array{sub:string, email:string, name:string, picture:?string} */
    private function checkClaims(\stdClass $c): array
    {
        if (!isset($c->exp) || !is_numeric($c->exp)) {
            throw new InvalidIdToken('期限がありません');
        }
        if (!isset($c->iss) || !is_string($c->iss) || !in_array($c->iss, self::ISSUERS, true)) {
            throw new InvalidIdToken('発行元が違います');
        }
        if (!isset($c->aud) || !is_string($c->aud) || !hash_equals($this->clientId, $c->aud)) {
            throw new InvalidIdToken('宛先が違います');
        }
        if (!isset($c->sub) || !is_string($c->sub) || $c->sub === '' || strlen($c->sub) > 255) {
            throw new InvalidIdToken('sub が正しくありません');
        }
        if (!isset($c->email) || !is_string($c->email) || $c->email === '' || strlen($c->email) > 320) {
            throw new InvalidIdToken('email が正しくありません');
        }
        if (!isset($c->email_verified) || ($c->email_verified !== true && $c->email_verified !== 'true')) {
            throw new InvalidIdToken('email が確認されていません');
        }
        $name = (isset($c->name) && is_string($c->name) && trim($c->name) !== '')
            ? $c->name
            : (explode('@', $c->email, 2)[0]);
        $picture = (isset($c->picture) && is_string($c->picture) && str_starts_with($c->picture, 'https://') && strlen($c->picture) <= 2048)
            ? $c->picture
            : null;
        return [
            'sub' => $c->sub,
            'email' => $c->email,
            'name' => mb_substr($name, 0, 255, 'UTF-8'),
            'picture' => $picture,
        ];
    }

    /** @return array<string,mixed>|null base64url の JSON のオブジェクト */
    private static function decodeObject(string $segment): ?array
    {
        if (preg_match('/^[A-Za-z0-9_-]+$/', $segment) !== 1) {
            return null;
        }
        $bin = base64_decode(strtr($segment, '-_', '+/'), true);
        if ($bin === false) {
            return null;
        }
        $data = json_decode($bin, true, 8);
        return is_array($data) && !array_is_list($data) ? $data : null;
    }
}
