<?php
declare(strict_types=1);

namespace App\Http;

final class Response
{
    /** @param list<string> $cookies Set-Cookie の値 */
    public function __construct(
        public readonly int $status,
        public readonly array $body,
        public readonly array $headers = [],
        public readonly array $cookies = [],
    ) {
    }

    /** Cookie を足した新しい Response を返す（$maxAge が 0 なら、Cookie を消す） */
    public function withCookie(string $name, string $value, int $maxAge, bool $secure): self
    {
        if (preg_match('/\A[!#$%&\'*+\-.^_`|~0-9A-Za-z]+\z/', $name) !== 1) {
            throw new \InvalidArgumentException('Cookie の名前が正しくありません');
        }
        if (preg_match('/[;,\s\x00-\x1f\x7f"\\\\]/', $value) === 1) {
            throw new \InvalidArgumentException('Cookie の値に使えない文字があります');
        }
        $cookie = "$name=$value; Max-Age=" . max(0, $maxAge) . '; Path=/; HttpOnly; SameSite=Lax' . ($secure ? '; Secure' : '');
        return new self($this->status, $this->body, $this->headers, [...$this->cookies, $cookie]);
    }

    public static function json(array $body, int $status = 200): self
    {
        return new self($status, $body);
    }

    /** 副作用なしで、送る状態と本文を返す。encode できなければ固定の 500 にする
     * @return array{0:int,1:string} */
    public function encode(): array
    {
        $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE;
        // JSON の小数を 12.3 のまま出す。PHP の設定（serialize_precision）に頼らず、encode の間だけ -1 にする
        $prev = ini_set('serialize_precision', '-1');
        try {
            $json = json_encode($this->body, $flags);
        } finally {
            if ($prev !== false) {
                ini_set('serialize_precision', $prev);
            }
        }
        if ($json !== false) {
            return [$this->status, $json];
        }
        error_log('JSON encode failed: ' . json_last_error_msg());
        return [500, '{"error":{"code":"INTERNAL","message":"サーバでエラーが起きました"}}'];
    }

    public function send(): void
    {
        [$status, $json] = $this->encode();
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        foreach ($this->headers as $name => $value) {
            header("$name: $value");
        }
        foreach ($this->cookies as $cookie) {
            header('Set-Cookie: ' . $cookie, false);
        }
        echo $json;
    }
}
