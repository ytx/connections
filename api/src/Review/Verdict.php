<?php
declare(strict_types=1);

namespace App\Review;

/**
 * Claude の答え。approve（公開してよい）、reject（公開しない。理由つき）、hold（人が見る）、failed（呼べなかった。確認待ちのまま）。
 * reason は、持ち主に見せてよい形（制御文字を除き、200 文字まで）。approve と failed では空
 */
final class Verdict
{
    public const APPROVE = 'approve';
    public const REJECT = 'reject';
    public const HOLD = 'hold';
    public const FAILED = 'failed';

    public function __construct(
        public readonly string $kind,
        public readonly string $reason,
        public readonly ?int $inputTokens = null,
        public readonly ?int $outputTokens = null,
    ) {
    }

    public static function failed(): self
    {
        return new self(self::FAILED, '');
    }

    /**
     * 持ち主の画面に出す理由の文。改行とタブは空白に、ほかの制御文字と、文字の向きを変える文字は除き、前後の空白を除く。
     * 長さは切らない（呼ぶ側が決める）。UTF-8 として読めなければ空。HTML としては、画面が逃がす
     */
    public static function sanitize(string $raw): string
    {
        $s = preg_replace('/[\r\n\t]+/u', ' ', $raw);
        $s = $s === null ? null : preg_replace('/[\p{Cc}\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', '', $s);
        return $s === null ? '' : trim($s);
    }
}
