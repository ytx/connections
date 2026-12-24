<?php
declare(strict_types=1);

namespace App\Places;

use App\Http\HttpError;

/**
 * 実物の配置（部屋に置く・外す）と、部屋の中の位置の保存の入力の検査。DB には触れない。
 * 部屋がその場所のものか、位置が部屋に収まるか、id がその部屋のものかは、呼ぶ側が DB で確かめる
 */
final class PlacementInput
{
    public const ROTATIONS = [0, 90, 180, 270];
    public const MAX_HEIGHT = 500;
    /** 位置の保存で、一度に送れる行の数（家具と実物を合わせて） */
    public const MAX_LAYOUT_ROWS = 400;

    public const ROTATION_MESSAGE = '向きは 0、90、180、270 のどれかで送ってください';
    public const HEIGHT_MESSAGE = '高さは 0 から ' . self::MAX_HEIGHT . ' の数（cm、小数は 1 桁まで）で入れてください';
    public const ROOM_MESSAGE = 'この場所の部屋を選んでください';
    public const MISSING_MESSAGE = 'この欄を送ってください';

    private const PLACE_KEYS = ['room_id', 'x_cm', 'y_cm', 'rotation', 'height_cm'];
    private const LAYOUT_KEYS = ['furniture', 'items'];
    private const ROW_KEYS = ['id', 'x_cm', 'y_cm'];

    /**
     * 向き。JSON の整数の 0、90、180、270 だけ（90.0、"90" は誤り）
     *
     * @throws \InvalidArgumentException
     */
    public static function rotation(mixed $raw): int
    {
        if (!is_int($raw) || !in_array($raw, self::ROTATIONS, true)) {
            throw new \InvalidArgumentException(self::ROTATION_MESSAGE);
        }
        return $raw;
    }

    /**
     * 床からの高さ（cm）。null（分からない）か、0〜MAX_HEIGHT の数。小数は 1 桁まで（12.34 は誤り。丸めない）
     *
     * @throws \InvalidArgumentException
     */
    public static function height(mixed $raw): ?float
    {
        if ($raw === null) {
            return null;
        }
        if ((!is_int($raw) && !is_float($raw)) || !is_finite((float) $raw) || $raw < 0 || $raw > self::MAX_HEIGHT) {
            throw new \InvalidArgumentException(self::HEIGHT_MESSAGE);
        }
        $tenths = round((float) $raw * 10);
        if (abs((float) $raw * 10 - $tenths) > 1e-6) {
            throw new \InvalidArgumentException(self::HEIGHT_MESSAGE);
        }
        return $tenths / 10;
    }

    /**
     * 実物の配置の本文。{"room_id": null}（このキーだけ）なら null（部屋から外す）。
     * そうでなければ 5 つのキー（room_id、x_cm、y_cm、rotation、height_cm）がどれも要る。一番上の段の、知らないキーは誤り
     *
     * @param array<string,mixed> $body
     * @return array{room_id:int, x_cm:int, y_cm:int, rotation:int, height_cm:?float}|null
     * @throws HttpError 422
     */
    public static function placement(array $body): ?array
    {
        $keys = array_map('strval', array_keys($body));
        if (array_key_exists('room_id', $body) && $body['room_id'] === null) {
            if ($keys !== ['room_id']) {
                throw ItemInput::invalid(['body' => ConnectionController::UNKNOWN_KEY_MESSAGE]);
            }
            return null;
        }
        $e = [];
        $out = [];
        foreach (self::PLACE_KEYS as $key) {
            if (!array_key_exists($key, $body)) {
                $e[$key] = self::MISSING_MESSAGE;
                continue;
            }
            $raw = $body[$key];
            try {
                $out[$key] = match ($key) {
                    'room_id' => is_int($raw) && $raw >= 1 ? $raw : throw new \InvalidArgumentException(self::ROOM_MESSAGE),
                    'x_cm', 'y_cm' => RoomInput::size($raw, 0, RoomInput::MAX_ROOM),
                    'rotation' => self::rotation($raw),
                    'height_cm' => self::height($raw),
                };
            } catch (\InvalidArgumentException $ex) {
                $e[$key] = $ex->getMessage();
            }
        }
        if (array_diff($keys, self::PLACE_KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || !isset($out['room_id'], $out['x_cm'], $out['y_cm'], $out['rotation']) || !array_key_exists('height_cm', $out)) {
            throw ItemInput::invalid($e);
        }
        return [
            'room_id' => $out['room_id'],
            'x_cm' => $out['x_cm'],
            'y_cm' => $out['y_cm'],
            'rotation' => $out['rotation'],
            'height_cm' => $out['height_cm'],
        ];
    }

    /**
     * 部屋の中の位置の保存の本文。furniture と items のキーがどちらも要る（空の配列でよい）。
     * 各行は {"id","x_cm","y_cm"}（位置は 0〜MAX_ROOM の整数）。同じ id が 2 回あれば誤り。合わせて MAX_LAYOUT_ROWS 行まで。
     * 誤りは、furniture か items の欄に、文を 1 つ（どの行かは示さない）
     *
     * @param array<string,mixed> $body
     * @return array{furniture:list<array{id:int, x_cm:int, y_cm:int}>, items:list<array{id:int, x_cm:int, y_cm:int}>}
     * @throws HttpError 422
     */
    public static function layout(array $body): array
    {
        $e = [];
        $out = ['furniture' => [], 'items' => []];
        foreach (self::LAYOUT_KEYS as $key) {
            try {
                $out[$key] = self::rows($body[$key] ?? null, $key === 'furniture' ? '家具' : '実物');
            } catch (\InvalidArgumentException $ex) {
                $e[$key] = $ex->getMessage();
            }
        }
        if (array_diff(array_map('strval', array_keys($body)), self::LAYOUT_KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e === [] && count($out['furniture']) + count($out['items']) > self::MAX_LAYOUT_ROWS) {
            $e['items'] = '一度に動かせるのは、家具と実物を合わせて ' . self::MAX_LAYOUT_ROWS . ' 個までです';
        }
        if ($e !== []) {
            throw ItemInput::invalid($e);
        }
        return $out;
    }

    /**
     * @return list<array{id:int, x_cm:int, y_cm:int}>
     * @throws \InvalidArgumentException
     */
    private static function rows(mixed $raw, string $what): array
    {
        if (!is_array($raw) || !array_is_list($raw)) {
            throw new \InvalidArgumentException("{$what}の並びを送ってください");
        }
        if (count($raw) > self::MAX_LAYOUT_ROWS) {
            throw new \InvalidArgumentException('一度に動かせるのは、家具と実物を合わせて ' . self::MAX_LAYOUT_ROWS . ' 個までです');
        }
        $out = [];
        $seen = [];
        foreach ($raw as $row) {
            if (!is_array($row) || array_is_list($row) || array_diff(array_map('strval', array_keys($row)), self::ROW_KEYS) !== []) {
                throw new \InvalidArgumentException("{$what}の行の形が正しくありません");
            }
            $id = $row['id'] ?? null;
            if (!is_int($id) || $id < 1) {
                throw new \InvalidArgumentException("{$what}の id が正しくありません");
            }
            if (isset($seen[$id])) {
                throw new \InvalidArgumentException("同じ{$what}が 2 回あります");
            }
            $seen[$id] = true;
            $out[] = [
                'id' => $id,
                'x_cm' => RoomInput::size($row['x_cm'] ?? null, 0, RoomInput::MAX_ROOM),
                'y_cm' => RoomInput::size($row['y_cm'] ?? null, 0, RoomInput::MAX_ROOM),
            ];
        }
        return $out;
    }
}
