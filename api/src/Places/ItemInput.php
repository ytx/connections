<?php
declare(strict_types=1);

namespace App\Places;

use App\Definitions\DefinitionInput;
use App\Http\HttpError;

/**
 * 実物の入力（JSON を配列にしたもの）の検査。DB には触れない。
 * 定義の持ち主と種類は DB を見ないと分からないので、呼ぶ側が確かめる（cableLength は種類を受け取る）。
 */
final class ItemInput
{
    /** 図の位置は −MAX_COORD〜MAX_COORD の整数 */
    public const MAX_COORD = 100000;
    public const NAME_MAX = 100;

    public const COORD_MESSAGE = '位置は -' . self::MAX_COORD . ' から ' . self::MAX_COORD . ' の整数で送ってください';
    public const DEFINITION_MESSAGE = '自分の定義を選んでください';
    /** 載せる結線図の誤り。形の誤りも、ほかの人の図・別の場所の図・無い図も、同じ文（あるかどうかを教えない） */
    public const DIAGRAM_MESSAGE = 'この場所の結線図を選んでください';

    /** 実物を置く本文の、一番上の段のキー（name と cable_length_cm は省いてもよい） */
    private const CREATE_KEYS = ['diagram_id', 'definition_id', 'name', 'x', 'y', 'cable_length_cm'];

    /**
     * 図の位置。JSON の整数だけを受ける（1.5、"10"、1e3 は誤り。1e3 は PHP では float になる）
     *
     * @throws \InvalidArgumentException
     */
    public static function coord(mixed $raw): int
    {
        if (!is_int($raw) || $raw < -self::MAX_COORD || $raw > self::MAX_COORD) {
            throw new \InvalidArgumentException(self::COORD_MESSAGE);
        }
        return $raw;
    }

    /**
     * 開いている結線図の id（実物を作る本文、ケーブルをはさむ本文の diagram_id）。
     * 無い・null なら null（必須かは呼ぶ側が決める）。JSON の 1 以上の整数だけ（"5"、5.0、0 は誤り）。
     * その場所の図かは、呼ぶ側が、場所の行を押さえた後に確かめる（DiagramItems::addInLockedPlace など）
     *
     * @throws \InvalidArgumentException
     */
    public static function diagramId(mixed $raw): ?int
    {
        if ($raw === null) {
            return null;
        }
        if (!is_int($raw) || $raw < 1) {
            throw new \InvalidArgumentException(self::DIAGRAM_MESSAGE);
        }
        return $raw;
    }

    /**
     * 実物の名前。空は null（図には定義の名前を出す）
     *
     * @throws \InvalidArgumentException
     */
    public static function name(mixed $raw): ?string
    {
        return NameInput::parse($raw, self::NAME_MAX, false);
    }

    /**
     * 実物のケーブルの長さ。定義の種類がケーブルでなければ、何が送られても null（定義のフォームと同じ）
     *
     * @throws \InvalidArgumentException
     */
    public static function cableLength(mixed $raw, string $kind): ?float
    {
        return $kind === 'cable' ? DefinitionInput::sizeValue($raw) : null;
    }

    /**
     * 実物を置く本文のうち、DB を見ずに確かめられるもの。cable_length_cm は含めない（種類を見てから cableLength で）。
     * 載せる結線図（diagram_id）と、その図の上の位置（x、y）は必須。一番上の段の知らないキーは誤り（body の欄）
     *
     * @param array<string,mixed> $body
     * @param array<string,string> $extra 呼ぶ側が見つけた誤り（あれば一緒に投げる）
     * @return array{definition_id:int, name:?string, x:int, y:int, diagram_id:int}
     * @throws HttpError 422
     */
    public static function create(array $body, array $extra = []): array
    {
        $e = [];
        $definitionId = $body['definition_id'] ?? null;
        if (!is_int($definitionId) || $definitionId < 1) {
            $e['definition_id'] = self::DEFINITION_MESSAGE;
        }
        $name = self::field($e, 'name', static fn (): ?string => self::name($body['name'] ?? null));
        $x = self::field($e, 'x', static fn (): int => self::coord($body['x'] ?? null));
        $y = self::field($e, 'y', static fn (): int => self::coord($body['y'] ?? null));
        $diagramId = self::field(
            $e,
            'diagram_id',
            static fn (): int => self::diagramId($body['diagram_id'] ?? null) ?? throw new \InvalidArgumentException(self::DIAGRAM_MESSAGE),
        );
        if (array_diff(array_map('strval', array_keys($body)), self::CREATE_KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        $e += $extra;
        if ($e !== [] || !is_int($definitionId) || !is_int($x) || !is_int($y) || !is_int($diagramId)) {
            throw self::invalid($e);
        }
        return ['definition_id' => $definitionId, 'name' => $name, 'x' => $x, 'y' => $y, 'diagram_id' => $diagramId];
    }

    /** @param array<string,string> $fields */
    public static function invalid(array $fields): HttpError
    {
        return new HttpError(422, 'VALIDATION', '入力を確かめてください', $fields);
    }

    /**
     * 1 つの欄を読む。誤りなら $e に文を入れて null
     *
     * @template T
     * @param array<string,string> $e
     * @param \Closure(): T $read
     * @return T|null
     */
    private static function field(array &$e, string $key, \Closure $read): mixed
    {
        try {
            return $read();
        } catch (\InvalidArgumentException $ex) {
            $e[$key] = $ex->getMessage();
            return null;
        }
    }
}
