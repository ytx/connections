<?php
declare(strict_types=1);

namespace App\Places;

/** 場所の公開リンクの合言葉（区切り 13）。乱数 24 バイトを base64url にした 32 文字 */
final class ShareToken
{
    public const LENGTH = 32;

    /** 新しい合言葉。英数字と `-` `_` の 32 文字 */
    public static function make(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    }

    /** 合言葉の形か（ちょうど 32 文字で、英数字と `-` `_` だけ） */
    public static function isValid(string $token): bool
    {
        return preg_match('/\A[A-Za-z0-9_-]{32}\z/', $token) === 1;
    }
}
