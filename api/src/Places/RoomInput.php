<?php
declare(strict_types=1);

namespace App\Places;

use App\Http\HttpError;

/** 部屋（と、後の Task の家具）の入力の検査。DB には触れない */
final class RoomInput
{
    /** 部屋の幅と奥行きは MIN_ROOM〜MAX_ROOM cm の整数 */
    public const MIN_ROOM = 50;
    public const MAX_ROOM = 5000;

    private const KEYS = ['name', 'width_cm', 'depth_cm'];

    /**
     * 大きさ（cm）。JSON の整数だけを受ける（12.5、100.0、"100"、null は誤り）
     *
     * @throws \InvalidArgumentException 文は、欄に出す日本語
     */
    public static function size(mixed $raw, int $min, int $max): int
    {
        if (!is_int($raw) || $raw < $min || $raw > $max) {
            throw new \InvalidArgumentException("{$min} から {$max} の整数（cm）で入れてください");
        }
        return $raw;
    }

    /**
     * 部屋を作る・変える本文。3 つの欄はどれも要る。一番上の段の、知らないキーは誤り
     *
     * @param array<string,mixed> $body
     * @return array{name:string, width_cm:int, depth_cm:int}
     * @throws HttpError 422
     */
    public static function room(array $body): array
    {
        $e = [];
        $name = null;
        try {
            $name = NameInput::parse($body['name'] ?? null, Rooms::NAME_MAX, true);
        } catch (\InvalidArgumentException $ex) {
            $e['name'] = $ex->getMessage();
        }
        $size = [];
        foreach (['width_cm', 'depth_cm'] as $key) {
            try {
                $size[$key] = self::size($body[$key] ?? null, self::MIN_ROOM, self::MAX_ROOM);
            } catch (\InvalidArgumentException $ex) {
                $e[$key] = $ex->getMessage();
            }
        }
        if (array_diff(array_map('strval', array_keys($body)), self::KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || $name === null || !isset($size['width_cm'], $size['depth_cm'])) {
            throw ItemInput::invalid($e);
        }
        return ['name' => $name, 'width_cm' => $size['width_cm'], 'depth_cm' => $size['depth_cm']];
    }
}
