<?php
declare(strict_types=1);

namespace App\Http;

/** id の読み方を 1 か所にする。パスの id も、本文や問い合わせの id も、ここで確かめる */
final class Ids
{
    /**
     * 1 以上の整数か、その形の文字列（先頭に 0 を付けない数字だけ）なら int。ほかは null。
     * PHP_INT_MAX を超える数字の並びも null（int に丸めない）
     */
    public static function positive(mixed $raw): ?int
    {
        if (is_int($raw)) {
            return $raw >= 1 ? $raw : null;
        }
        if (!is_string($raw) || preg_match('/\A[1-9][0-9]*\z/', $raw) !== 1) {
            return null;
        }
        $max = (string) PHP_INT_MAX;
        if (strlen($raw) > strlen($max) || (strlen($raw) === strlen($max) && strcmp($raw, $max) > 0)) {
            return null;
        }
        return (int) $raw;
    }

    /** パスの id。読めなければ 404（あるかどうかを教えない） */
    public static function path(string $raw): int
    {
        return self::positive($raw) ?? throw new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
