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

    /** 実物を作る本文で、載せる結線図（diagram_id）と置く部屋（placement）が、両方ある・どちらも無い（body の欄） */
    public const ONE_OF_MESSAGE = '載せる結線図（diagram_id）か、置く部屋（placement）の、どちらか 1 つを送ってください';
    /** placement が、キーと値の組（JSON のオブジェクト）でない（placement の欄） */
    public const PLACEMENT_MESSAGE = '部屋に置く位置を送ってください';

    /**
     * 実物を置く本文の、一番上の段のキー（name と cable_length_cm は省いてもよい）。
     * definition_id と catalog_definition_id は、どちらか 1 つ（definitionChoice）
     */
    private const CREATE_KEYS = ['diagram_id', 'definition_id', 'catalog_definition_id', 'name', 'x', 'y', 'cable_length_cm'];
    /** 配置図から作る本文の、一番上の段のキー（name と cable_length_cm は省いてもよい。x、y は結線図の位置なので、送れない） */
    private const CREATE_PLACED_KEYS = ['placement', 'definition_id', 'catalog_definition_id', 'name', 'cable_length_cm'];

    /**
     * 実物を作る本文の、定義の選び方。definition_id（自分の定義）か、catalog_definition_id（汎用の定義か、ほかの人の公開中の定義。
     * 区切り 12。サーバが自分の写しを決めてから置く）の、どちらか 1 つ。値は JSON の 1 以上の整数。
     * 両方のキーがある（値が null でも）、どちらも無い、値の形が違う、は null（呼ぶ側が definition_id の欄の DEFINITION_MESSAGE にする）
     *
     * @param array<string,mixed> $body
     * @return array{catalog:bool, id:int}|null
     */
    public static function definitionChoice(array $body): ?array
    {
        $own = array_key_exists('definition_id', $body);
        if ($own === array_key_exists('catalog_definition_id', $body)) {
            return null;
        }
        $id = $own ? $body['definition_id'] : $body['catalog_definition_id'];
        return is_int($id) && $id >= 1 ? ['catalog' => !$own, 'id' => $id] : null;
    }

    /**
     * 返す配列の、定義のキー。送られたほう（definition_id か catalog_definition_id）を、そのまま返す
     *
     * @param array{catalog:bool, id:int} $choice
     * @return array{definition_id:int}|array{catalog_definition_id:int}
     */
    private static function choiceKey(array $choice): array
    {
        return $choice['catalog'] ? ['catalog_definition_id' => $choice['id']] : ['definition_id' => $choice['id']];
    }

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
     * 定義は definitionChoice。返す配列には、送られたほうのキー（definition_id か catalog_definition_id）が入る
     *
     * @param array<string,mixed> $body
     * @param array<string,string> $extra 呼ぶ側が見つけた誤り（あれば一緒に投げる）
     * @return array{definition_id?:int, catalog_definition_id?:int, name:?string, x:int, y:int, diagram_id:int}
     * @throws HttpError 422
     */
    public static function create(array $body, array $extra = []): array
    {
        $e = [];
        $choice = self::definitionChoice($body);
        if ($choice === null) {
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
        if ($e !== [] || $choice === null || !is_int($x) || !is_int($y) || !is_int($diagramId)) {
            throw self::invalid($e);
        }
        return self::choiceKey($choice) + ['name' => $name, 'x' => $x, 'y' => $y, 'diagram_id' => $diagramId];
    }

    /**
     * 配置図から実物を作る本文（placement つき）のうち、DB を見ずに確かめられるもの。cable_length_cm は含めない。
     * placement は PUT /items/{id}/placement の本文と同じ形で、誤りの欄の名前も同じ（room_id、x_cm、y_cm、rotation、height_cm）。
     * ただし、部屋から外す形（{"room_id": null}）は room_id の誤り。placement の中の知らないキーと、
     * placement がオブジェクトでないときは placement の欄。diagram_id も一緒に送ったときは body の欄（ONE_OF_MESSAGE）。
     * 一番上の段の知らないキー（x、y を含む）は body の欄
     *
     * 定義は create と同じ（definitionChoice）
     *
     * @param array<string,mixed> $body
     * @param array<string,string> $extra 呼ぶ側が見つけた誤り（あれば一緒に投げる）
     * @return array{definition_id?:int, catalog_definition_id?:int, name:?string, placement:array{room_id:int, x_cm:int, y_cm:int, rotation:int, height_cm:?float}}
     * @throws HttpError 422
     */
    public static function createPlaced(array $body, array $extra = []): array
    {
        $e = [];
        $choice = self::definitionChoice($body);
        if ($choice === null) {
            $e['definition_id'] = self::DEFINITION_MESSAGE;
        }
        $name = self::field($e, 'name', static fn (): ?string => self::name($body['name'] ?? null));
        $spot = null;
        $raw = $body['placement'] ?? null;
        if (!is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            $e['placement'] = self::PLACEMENT_MESSAGE;
        } else {
            try {
                $spot = PlacementInput::placement($raw);
                if ($spot === null) {
                    $e['room_id'] = PlacementInput::ROOM_MESSAGE;
                }
            } catch (HttpError $ex) {
                foreach ($ex->fields as $key => $message) {
                    $e[$key === 'body' ? 'placement' : $key] = $message;
                }
            }
        }
        $keys = array_map('strval', array_keys($body));
        if (in_array('diagram_id', $keys, true)) {
            $e['body'] = self::ONE_OF_MESSAGE;
        } elseif (array_diff($keys, self::CREATE_PLACED_KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        $e += $extra;
        if ($e !== [] || $choice === null || $spot === null) {
            throw self::invalid($e);
        }
        return self::choiceKey($choice) + ['name' => $name, 'placement' => $spot];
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
