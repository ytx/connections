<?php
declare(strict_types=1);

namespace App\Http;

final class Router
{
    /** @var list<array{string,string,callable}> */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler): void
    {
        $regex = '#^' . preg_replace('#\\\{(\w+)\\\}#', '(?P<$1>[^/]+)', preg_quote($pattern, '#')) . '$#D';   // D: $ を、末尾の改行の手前にも一致させない
        $this->routes[] = [strtoupper($method), $regex, $handler];
    }

    public function dispatch(Request $request): Response
    {
        $pathMatched = false;
        foreach ($this->routes as [$method, $regex, $handler]) {
            if (preg_match($regex, $request->path, $m) !== 1) {
                continue;
            }
            $pathMatched = true;
            if ($method !== $request->method) {
                continue;
            }
            $params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);
            return $handler($request, $params);
        }
        if ($pathMatched) {
            throw new HttpError(405, 'METHOD_NOT_ALLOWED', '許可されていないメソッドです');
        }
        throw new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
