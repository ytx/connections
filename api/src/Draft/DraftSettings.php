<?php
declare(strict_types=1);

namespace App\Draft;

use App\Config;
use App\Review\ReviewSettings;

/**
 * 設定の draft.*（1 人と全体の、1 日の上限）の読み方を、1 か所にする（設計書 5.17）。
 * API キーとモデルは、公開の確認と同じ review.api_key、review.model を使う
 */
final class DraftSettings
{
    public const DEFAULT_USER_DAILY_MAX = 10;
    public const DEFAULT_DAILY_MAX = 200;

    /** Claude に作ってもらえるか。キーがあり、2 つの上限が、どちらも 1 以上（その日の残りは、見ない） */
    public static function enabled(Config $config): bool
    {
        return ReviewSettings::apiKey($config) !== '' && self::userDailyMax($config) >= 1 && self::dailyMax($config) >= 1;
    }

    /** draft.user_daily_max（1 人の、直近 24 時間の上限） */
    public static function userDailyMax(Config $config): int
    {
        return self::count($config, 'draft.user_daily_max', self::DEFAULT_USER_DAILY_MAX);
    }

    /** draft.daily_max（全員の、直近 24 時間の上限） */
    public static function dailyMax(Config $config): int
    {
        return self::count($config, 'draft.daily_max', self::DEFAULT_DAILY_MAX);
    }

    /** 整数（その形の文字も）。負の数は 0（呼ばない。費用を守る側）。無い・数でない値は既定 */
    private static function count(Config $config, string $key, int $default): int
    {
        try {
            $v = $config->get($key);
        } catch (\OutOfBoundsException) {
            return $default;
        }
        if (is_string($v) && preg_match('/\A-?\d{1,9}\z/', $v) === 1) {
            $v = (int) $v;
        }
        return is_int($v) ? max(0, $v) : $default;
    }
}
