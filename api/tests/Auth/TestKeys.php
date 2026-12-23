<?php
declare(strict_types=1);

namespace Tests\Auth;

/** テスト用の RSA 2048 の鍵。JWKS を返し、JWT に署名する（鍵の生成は遅いので、テストのクラスごとに 1 回） */
final class TestKeys
{
    private \OpenSSLAsymmetricKey $key;
    private string $publicPem;
    /** @var array<string,string> */
    private array $jwk;

    public function __construct(public readonly string $kid = 'test-kid-1')
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        if ($key === false) {
            throw new \RuntimeException('テスト用の鍵を作れません');
        }
        $this->key = $key;
        $details = openssl_pkey_get_details($key);
        $this->publicPem = $details['key'];
        $this->jwk = [
            'kty' => 'RSA',
            'kid' => $kid,
            'use' => 'sig',
            'alg' => 'RS256',
            'n' => self::b64($details['rsa']['n']),
            'e' => self::b64($details['rsa']['e']),
        ];
    }

    public static function b64(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    /** @return array{keys: list<array<string,string>>} */
    public function jwks(): array
    {
        return ['keys' => [$this->jwk]];
    }

    public function publicPem(): string
    {
        return $this->publicPem;
    }

    /** @param array<string,mixed> $claims @param array<string,mixed> $header */
    public function sign(array $claims, array $header = []): string
    {
        $header = array_merge(['alg' => 'RS256', 'typ' => 'JWT', 'kid' => $this->kid], $header);
        $input = self::b64((string) json_encode($header)) . '.' . self::b64((string) json_encode($claims));
        openssl_sign($input, $sig, $this->key, OPENSSL_ALGO_SHA256);
        return $input . '.' . self::b64($sig);
    }

    /** ライブラリを通さず、ヘッダと本文と署名（生の文字列）から組み立てる */
    public static function raw(array $header, array $claims, string $signature = ''): string
    {
        return self::b64((string) json_encode($header)) . '.' . self::b64((string) json_encode($claims)) . '.' . self::b64($signature);
    }
}
