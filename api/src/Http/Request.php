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
    ) {
    }

    public static function fromGlobals(): self
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (str_starts_with($key, 'HTTP_') && is_string($value)) {
                $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
            }
        }
        return new self(
            strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')),
            self::pathFromUri((string) ($_SERVER['REQUEST_URI'] ?? '/')),
            $_GET,
            $headers,
            (string) file_get_contents('php://input'),
        );
    }

    /** '/api' の手前までを捨てる（サブフォルダ配置でも動くように） */
    public static function pathFromUri(string $uri): string
    {
        $path = rawurldecode(explode('?', $uri, 2)[0]);
        if (str_ends_with($path, '/api')) {
            $path = '/';
        } else {
            $pos = strpos($path, '/api/');
            if ($pos !== false) {
                $path = substr($path, $pos + 4);
            }
        }
        $path = rtrim($path, '/');
        return $path === '' ? '/' : $path;
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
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
