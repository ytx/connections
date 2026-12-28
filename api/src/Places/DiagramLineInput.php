<?php
declare(strict_types=1);

namespace App\Places;

use App\Http\HttpError;

/**
 * 結線図の線のずれの保存の本文（{"lines":[{"connection_id","dx"}]}）の検査。DB には触れない。
 * 結線がその図の場所のものかは、呼ぶ側（DiagramLines）が、場所の行を押さえた後に確かめる
 */
final class DiagramLineInput
{
    /** 一度に送れる行の数 */
    public const MAX_ROWS = 300;
    /** ずれの大きさの上限（図の座標。正にも負にも） */
    public const MAX_DX = 2000;

    public const EMPTY_MESSAGE = '線を送ってください';
    public const TOO_MANY_MESSAGE = '一度に送れるのは ' . self::MAX_ROWS . ' 本までです';
    public const ROW_MESSAGE = '線の行の形が正しくありません';
    public const ID_MESSAGE = '結線の id が正しくありません';
    public const DUPLICATE_MESSAGE = '同じ結線が 2 回あります';
    public const DX_MESSAGE = '線の位置は、-' . self::MAX_DX . '〜' . self::MAX_DX . ' の整数にしてください';

    private const KEYS = ['lines'];
    private const ROW_KEYS = ['connection_id', 'dx'];

    /**
     * 本文の lines。1〜MAX_ROWS 行。各行はキーがちょうど connection_id、dx。dx は -MAX_DX〜MAX_DX の整数（0 は、その行を消す）。
     * 同じ connection_id が 2 回あれば誤り。誤りは lines の欄に文を 1 つ（どの行かは示さない）。一番上の段の、知らないキーは body の欄
     *
     * @param array<string,mixed> $body
     * @return list<array{connection_id:int, dx:int}>
     * @throws HttpError 422
     */
    public static function lines(array $body): array
    {
        $e = [];
        $rows = [];
        try {
            $rows = self::rows($body['lines'] ?? null);
        } catch (\InvalidArgumentException $ex) {
            $e['lines'] = $ex->getMessage();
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
     * @return list<array{connection_id:int, dx:int}>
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
            $id = $row['connection_id'];
            if (!is_int($id) || $id < 1) {
                throw new \InvalidArgumentException(self::ID_MESSAGE);
            }
            if (isset($seen[$id])) {
                throw new \InvalidArgumentException(self::DUPLICATE_MESSAGE);
            }
            $seen[$id] = true;
            $dx = $row['dx'];
            if (!is_int($dx) || $dx < -self::MAX_DX || $dx > self::MAX_DX) {
                throw new \InvalidArgumentException(self::DX_MESSAGE);
            }
            $out[] = ['connection_id' => $id, 'dx' => $dx];
        }
        return $out;
    }
}
