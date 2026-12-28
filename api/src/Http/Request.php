<?php
declare(strict_types=1);

namespace App\Http;

final class Request
{
    /** @param array<string,string> $headers キーは小文字 */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query,
        public readonly array $headers,
        public readonly string $body,
        /** @var array<string,string> */
        public readonly array $cookies = [],
        /** 相手の IP アドレス（REMOTE_ADDR）。無ければ空の文字 */
        private readonly string $remoteAddr = '',
    ) {
    }

    public static function fromGlobals(): self
    {
        $headers = self::headersFromServer($_SERVER);
        return new self(
            strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
            self::pathFromUri((string) ($_SERVER['REQUEST_URI'] ?? '/')),
            $_GET,
            $headers,
            (string) file_get_contents('php://input'),
            array_filter($_COOKIE, 'is_string'),
            is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '',
        );
    }

    /**
     * $_SERVER からヘッダを集める。Content-Type と Content-Length は、CGI では HTTP_ が付かないので別に拾う
     *
     * @return array<string,string> キーは小文字
     */
    public static function headersFromServer(array $server): array
    {
        $headers = [];
        foreach ($server as $key => $value) {
            if (!is_string($key) || !is_string($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
            } elseif ($key === 'CONTENT_TYPE' || $key === 'CONTENT_LENGTH') {
                $name = strtolower(str_replace('_', '-', $key));
                $headers[$name] ??= $value;   // HTTP_ 付きがあれば、そちらを優先
            }
        }
        return $headers;
    }

    /** '/api' の手前までを捨てる（サブフォルダ配置でも動くように） */
    public static function pathFromUri(string $uri): string
    {
        $path = rawurldecode(explode('?', $uri, 2)[0]);
        if (preg_match('#/api(?=/|$)#', $path, $m, PREG_OFFSET_CAPTURE) === 1) {
            $path = substr($path, $m[0][1] + 4);
        }
        $path = rtrim($path, '/');
        return $path === '' ? '/' : $path;
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
    }

    /** 相手の IP アドレス（REMOTE_ADDR だけを見る。X-Forwarded-For などのヘッダは、送る側が好きに書けるので見ない） */
    public function remoteAddr(): string
    {
        return $this->remoteAddr;
    }

    public function cookie(string $name): ?string
    {
        $v = $this->cookies[$name] ?? null;
        return is_string($v) ? $v : null;
    }

    public function json(): array
    {
        try {
            $data = json_decode($this->body, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new HttpError(400, 'INVALID_JSON', 'JSON として読めません');
        }
        if (!is_array($data) || ($data !== [] && array_is_list($data))) {
            throw new HttpError(400, 'INVALID_JSON', 'JSON のオブジェクトが必要です');
        }
        return $data;
    }
}
