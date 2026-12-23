<?php
declare(strict_types=1);

namespace App\Http;

/** リクエストの門番。設定と違うホスト名と、別サイトからの書き込みを断る */
final class Guard
{
    public const WRITE_HEADER = 'X-Connections-Request';

    /** 独自のヘッダを求めないメソッド（許可リスト）。これ以外は、知らないメソッドも書き込みとして扱う */
    private const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

    public static function check(Request $request, string $appUrl): void
    {
        $expected = self::hostOfUrl($appUrl);
        $host = $request->header('Host');
        $actual = $host === null ? null : self::hostOfHostHeader($host);
        if ($expected === null || $actual === null || $actual !== $expected) {
            throw new HttpError(421, 'WRONG_HOST', 'このホスト名では使えません');
        }

        if (in_array($request->method, self::SAFE_METHODS, true) || str_starts_with($request->path, '/_ops/')) {
            return;
        }
        if ($request->header(self::WRITE_HEADER) !== '1') {
            throw new HttpError(403, 'CSRF', 'リクエストを確認できませんでした');
        }
        $origin = $request->header('Origin');
        if ($origin !== null && self::hostOfOrigin($origin) !== $expected) {
            throw new HttpError(403, 'CSRF', 'リクエストを確認できませんでした');
        }
    }

    private const HOST_PATTERN = '[a-z0-9.-]+|\[[0-9a-f:.]+\]';

    /** Host ヘッダの値から、ポートを除いた小文字のホスト名。読めなければ null（@ や / などを含む値は読まない） */
    private static function hostOfHostHeader(string $value): ?string
    {
        if (preg_match('/\A(' . self::HOST_PATTERN . ')(?::\d{1,5})?\z/i', $value, $m) !== 1) {
            return null;
        }
        return strtolower($m[1]);
    }

    /** Origin の値（スキーム://ホスト[:ポート]だけ）から、小文字のホスト名。`null` や読めない値は null */
    private static function hostOfOrigin(string $value): ?string
    {
        if (preg_match('/\Ahttps?:\/\/(' . self::HOST_PATTERN . ')(?::\d{1,5})?\z/i', $value, $m) !== 1) {
            return null;
        }
        return strtolower($m[1]);
    }

    private static function hostOfUrl(string $url): ?string
    {
        $host = parse_url($url, PHP_URL_HOST);
        return is_string($host) && $host !== '' ? strtolower($host) : null;
    }
}
