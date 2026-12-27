<?php
declare(strict_types=1);

namespace App\Review;

use App\Config;

/** 設定の review.*（API キー、モデル、1 日の上限）の読み方を、1 か所にする */
final class ReviewSettings
{
    public const DEFAULT_MODEL = 'claude-haiku-5-5';
    public const DEFAULT_DAILY_MAX = 200;

    /** review.api_key。無い・文字でなければ空（Claude を使わない） */
    public static function apiKey(Config $config): string
    {
        $v = self::get($config, 'review.api_key');
        return is_string($v) ? trim($v) : '';
    }

    /** review.model。無い・空なら既定 */
    public static function model(Config $config): string
    {
        $v = self::get($config, 'review.model');
        return is_string($v) && trim($v) !== '' ? trim($v) : self::DEFAULT_MODEL;
    }

    /** review.daily_max。0 以上の整数（その形の文字も）。読めない値は既定 */
    public static function dailyMax(Config $config): int
    {
        $v = self::get($config, 'review.daily_max');
        if (is_int($v)) {
            return $v >= 0 ? $v : self::DEFAULT_DAILY_MAX;
        }
        return is_string($v) && preg_match('/\A\d{1,9}\z/', $v) === 1 ? (int) $v : self::DEFAULT_DAILY_MAX;
    }

    private static function get(Config $config, string $key): string|int|bool|null
    {
        try {
            return $config->get($key);
        } catch (\OutOfBoundsException) {
            return null;
        }
    }
}
