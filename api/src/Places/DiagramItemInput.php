<?php
declare(strict_types=1);

namespace App\Places;

use App\Http\HttpError;

/**
 * 結線図に載せる・図ごとの位置の保存の本文（{"items":[{"id","x","y"}]}）の検査。DB には触れない。
 * 実物がその場所のものか、その図に載っているかは、呼ぶ側（DiagramItems）が、場所の行を押さえた後に確かめる
 */
final class DiagramItemInput
{
    /** 一度に送れる行の数。1 つの場所の実物の上限と同じ */
    public const MAX_ROWS = Items::MAX_PER_PLACE;

    public const EMPTY_MESSAGE = '実物を送ってください';
    public const TOO_MANY_MESSAGE = '一度に送れるのは ' . self::MAX_ROWS . ' 個までです';
    public const ROW_MESSAGE = '実物の行の形が正しくありません';
    public const ID_MESSAGE = '実物の id が正しくありません';
    public const DUPLICATE_MESSAGE = '同じ実物が 2 回あります';

    private const KEYS = ['items'];
    private const ROW_KEYS = ['id', 'x', 'y'];

    /**
     * 本文の items。1〜MAX_ROWS 行。各行はキーがちょうど id、x、y（位置は ItemInput::coord と同じ）。同じ id が 2 回あれば誤り。
     * 誤りは items の欄に文を 1 つ（どの行かは示さない）。一番上の段の、知らないキーは body の欄
     *
     * @param array<string,mixed> $body
     * @return list<array{id:int, x:int, y:int}>
     * @throws HttpError 422
     */
    public static function items(array $body): array
    {
        $e = [];
        $rows = [];
        try {
            $rows = self::rows($body['items'] ?? null);
        } catch (\InvalidArgumentException $ex) {
            $e['items'] = $ex->getMessage();
        }
        if (array_diff(array_map('strval', array_keys($body)), self::KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== []) {
            throw ItemInput::invalid($e);
        }
        return $rows;
    }

    /**
     * @return list<array{id:int, x:int, y:int}>
     * @throws \InvalidArgumentException
     */
    private static function rows(mixed $raw): array
    {
        if (!is_array($raw) || !array_is_list($raw) || $raw === []) {
            throw new \InvalidArgumentException(self::EMPTY_MESSAGE);
        }
        if (count($raw) > self::MAX_ROWS) {
            throw new \InvalidArgumentException(self::TOO_MANY_MESSAGE);
        }
        $out = [];
        $seen = [];
        foreach ($raw as $row) {
            if (!is_array($row) || array_is_list($row)) {
                throw new \InvalidArgumentException(self::ROW_MESSAGE);
            }
            $keys = array_map('strval', array_keys($row));
            sort($keys);
            if ($keys !== self::ROW_KEYS) {
                throw new \InvalidArgumentException(self::ROW_MESSAGE);
            }
            $id = $row['id'];
            if (!is_int($id) || $id < 1) {
                throw new \InvalidArgumentException(self::ID_MESSAGE);
            }
            if (isset($seen[$id])) {
                throw new \InvalidArgumentException(self::DUPLICATE_MESSAGE);
            }
            $seen[$id] = true;
            $out[] = ['id' => $id, 'x' => ItemInput::coord($row['x']), 'y' => ItemInput::coord($row['y'])];
        }
        return $out;
    }
}
