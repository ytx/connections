<?php
declare(strict_types=1);

namespace App\Http;

final class Response
{
    public function __construct(public readonly int $status, public readonly array $body, public readonly array $headers = [])
    {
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
        $json = json_encode($this->body, $flags);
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
        echo $json;
    }
}
