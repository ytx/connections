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
    /** 家具の幅と奥行きの下限（cm）。上限は部屋の大きさで、はみ出しの検査（Furniture::fits）で確かめる */
    public const MIN_FURNITURE = 5;

    private const KEYS = ['name', 'width_cm', 'depth_cm'];
    private const POSITION_KEYS = ['x_cm', 'y_cm'];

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

    /**
     * 家具を置く本文（$withPosition。name、x_cm、y_cm、width_cm、depth_cm）と、変える本文（name、width_cm、depth_cm）。
     * どの欄も要る。位置は 0〜MAX_ROOM、大きさは MIN_FURNITURE〜MAX_ROOM の整数。部屋に収まるかは、ここでは見ない。
     * 一番上の段の、知らないキーは誤り（変える本文の x_cm、y_cm も知らないキー）
     *
     * @param array<string,mixed> $body
     * @return array{name:string, x_cm:int, y_cm:int, width_cm:int, depth_cm:int}|array{name:string, width_cm:int, depth_cm:int}
     * @throws HttpError 422
     */
    public static function furniture(array $body, bool $withPosition): array
    {
        $e = [];
        $out = [];
        try {
            $out['name'] = NameInput::parse($body['name'] ?? null, Furniture::NAME_MAX, true);
        } catch (\InvalidArgumentException $ex) {
            $e['name'] = $ex->getMessage();
        }
        $ranges = ($withPosition ? ['x_cm' => 0, 'y_cm' => 0] : []) + ['width_cm' => self::MIN_FURNITURE, 'depth_cm' => self::MIN_FURNITURE];
        foreach ($ranges as $key => $min) {
            try {
                $out[$key] = self::size($body[$key] ?? null, $min, self::MAX_ROOM);
            } catch (\InvalidArgumentException $ex) {
                $e[$key] = $ex->getMessage();
            }
        }
        $keys = $withPosition ? [...self::KEYS, ...self::POSITION_KEYS] : self::KEYS;
        if (array_diff(array_map('strval', array_keys($body)), $keys) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || !is_string($out['name'] ?? null)) {
            throw ItemInput::invalid($e);
        }
        return $out;
    }
}
