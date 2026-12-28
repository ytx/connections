<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Definitions\DefinitionController;
use App\Definitions\Definitions;
use App\Definitions\TooManyDefinitions;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 結線の API（つなぐ、外す、ケーブルを替える、直接つなぐに変える、直接の線にケーブルをはさむ、端を別の端子へ替える）。
 * ほかの人の場所、実物、結線は、あることも教えない（無いものと同じ 404）。持ち主を確かめてから本文を読む。
 * 本文の中の実物、ポート、ケーブルの定義が、この場所・自分のものでないときは、どれも同じ 422（あるかどうかを教えない）。
 *
 * @phpstan-import-type End from Connections
 * @phpstan-import-type Written from Connections
 */
final class ConnectionController
{
    public const SAME_PORT_MESSAGE = '両端に同じポートは選べません';
    public const SAME_ITEM_MESSAGE = '同じ実物のポートどうしは、ケーブルをはさんでつないでください';
    public const VIA_IS_END_MESSAGE = 'つなぐ実物とは別のケーブルを選んでください';
    public const TAKEN_MESSAGE = 'そのポートには、すでに結線があります。読み込み直してください';
    public const UNKNOWN_KEY_MESSAGE = '知らない項目があります';

    public function __construct(
        private readonly Connections $connections,
        private readonly Items $items,
        private readonly Places $places,
        private readonly Definitions $definitions,
        private readonly AccountController $auth,
        private readonly AutoCable $autoCable,
    ) {
    }

    public function create(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        $place = $this->places->ownedBy(Ids::path($placeId), $viewerId) ?? throw self::notFound();
        $body = $request->json();

        $e = [];
        $a = self::end($body['a'] ?? null);
        $b = self::end($body['b'] ?? null);
        if ($a === null) {
            $e['a'] = Connections::END_MESSAGE;
        }
        if ($b === null) {
            $e['b'] = Connections::END_MESSAGE;
        }
        $via = null;
        try {
            $via = self::via($body['via'] ?? null);
        } catch (\InvalidArgumentException $ex) {
            $e['via'] = $ex->getMessage();
        }
        // 開いている結線図。定義から新しいケーブルを作るときは必須（作ったケーブルを載せる）。そのほかは任意で、送られたら確かめる
        $diagramId = null;
        try {
            $diagramId = ItemInput::diagramId($body['diagram_id'] ?? null);
            if ($diagramId === null && (isset($via['definition_id']) || isset($via['auto']))) {
                $e['diagram_id'] = ItemInput::DIAGRAM_MESSAGE;
            }
        } catch (\InvalidArgumentException $ex) {
            $e['diagram_id'] = $ex->getMessage();
        }
        if ($a !== null && $b !== null) {
            if ($a === $b) {
                $e['b'] = self::SAME_PORT_MESSAGE;
            } elseif ($via === null && !isset($e['via']) && $a['item_id'] === $b['item_id']) {
                $e['b'] = self::SAME_ITEM_MESSAGE;
            }
            if (isset($via['item_id']) && in_array($via['item_id'], [$a['item_id'], $b['item_id']], true)) {
                $e['via'] = self::VIA_IS_END_MESSAGE;
            }
        }
        // 一番上の段のキーは a、b、via、diagram_id だけ（via と diagram_id は無くてもよい）。打ち間違い（"Via" など）を、黙って直接の結線にしない
        if (array_diff(array_map('strval', array_keys($body)), ['a', 'b', 'via', 'diagram_id']) !== []) {
            $e['body'] = self::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || $a === null || $b === null) {
            throw ItemInput::invalid($e);
        }

        if (isset($via['auto'])) {
            // 写しを作る前に、図がこの場所のものかを、ロックなしで 1 回読んで確かめる（誤った図で、写しだけができないように）。
            // 読んだ後に図が消される場合は、connect が場所の行のロックの後に、もう一度確かめる
            if ($diagramId === null || !$this->connections->diagramLooksInPlace($diagramId, $place['id'])) {
                throw ItemInput::invalid(['diagram_id' => ItemInput::DIAGRAM_MESSAGE]);
            }
            // 合う汎用のケーブルを選び、自分の写しを用意する（場所のトランザクションの外で、先に）。null は直接
            try {
                $cable = $this->autoCable->via($place['id'], $viewerId, $a, $b);
            } catch (InvalidConnection $ex) {
                throw ItemInput::invalid($ex->fields);
            } catch (TooManyDefinitions) {
                throw DefinitionController::tooMany();
            }
            $via = $cable === null ? null : $cable + ['x' => $via['x'], 'y' => $via['y']];
        }
        $written = $this->write(fn (): array => $this->connections->connect($place['id'], $viewerId, $a, $b, $via, $diagramId));
        return Response::json($this->result($written, $via['definition_id'] ?? null), 201);
    }

    public function delete(Request $request, string $connectionId): Response
    {
        $viewerId = $this->viewer($request);
        if (!$this->connections->delete(Ids::path($connectionId), $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    public function swap(Request $request, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $item = $this->items->find(Ids::path($itemId));
        if ($item === null || $this->places->ownedBy($item['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        $with = self::replacement($request->json());
        $written = $this->write(fn (): array => $this->connections->swap($item['id'], $viewerId, $with));
        return Response::json($this->result($written, $with['definition_id'] ?? null));
    }

    /** 直接つなぐに変える。本文は無し（空か {}） */
    public function bypass(Request $request, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $item = $this->items->find(Ids::path($itemId));
        if ($item === null || $this->places->ownedBy($item['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        $body = trim($request->body) === '' ? [] : $request->json();
        if ($body !== []) {
            throw ItemInput::invalid(['body' => self::UNKNOWN_KEY_MESSAGE]);
        }
        $done = $this->write(fn (): array => $this->connections->bypass($item['id'], $viewerId));
        return Response::json([
            'connections' => $this->connections->byIds([$done['connection']]),
            'removed_item_id' => $done['removed_item_id'],
        ]);
    }

    /**
     * 直接の線に、ケーブルをはさむ。本文は {"item_id"} か {"definition_id","x","y"} と、diagram_id
     * （definition_id のときは必須。item_id のときは任意で、送られたら確かめる）。応答は、つなぐ API と同じ形
     */
    public function insertCable(Request $request, string $connectionId): Response
    {
        $viewerId = $this->viewer($request);
        $id = Ids::path($connectionId);
        $placeId = $this->connections->placeIdOf($id);
        if ($placeId === null || $this->places->ownedBy($placeId, $viewerId) === null) {
            throw self::notFound();
        }
        $body = $request->json();

        $e = [];
        $keys = array_map('strval', array_keys($body));
        $via = null;
        if (array_diff($keys, ['item_id', 'definition_id', 'x', 'y', 'diagram_id']) !== []) {
            $e['body'] = self::UNKNOWN_KEY_MESSAGE;
        } else {
            // diagram_id を除いた残りが、つなぐ API の via と同じ形（auto は上で知らない項目になる）
            try {
                $via = self::via(array_diff_key($body, ['diagram_id' => true]));
            } catch (\InvalidArgumentException $ex) {
                $e['via'] = $ex->getMessage();
            }
        }
        $diagramId = null;
        try {
            $diagramId = ItemInput::diagramId($body['diagram_id'] ?? null);
            if ($diagramId === null && isset($via['definition_id'])) {
                $e['diagram_id'] = ItemInput::DIAGRAM_MESSAGE;
            }
        } catch (\InvalidArgumentException $ex) {
            $e['diagram_id'] = $ex->getMessage();
        }
        if ($e !== [] || $via === null || isset($via['auto'])) {
            throw ItemInput::invalid($e);
        }
        $written = $this->write(fn (): array => $this->connections->insertCable($id, $viewerId, $via, $diagramId));
        return Response::json($this->result($written, $via['definition_id'] ?? null), 201);
    }

    /**
     * 結線の端を、別の端子へ替える。本文は {"from": {"item_id","port_id"}, "to": {"item_id","port_id"}}。
     * 応答は、つなぐ API で直接つないだときと同じ形（結線 1 つ）。替えたときは 201、to が from と同じで何も変えなかったときは 200
     */
    public function move(Request $request, string $connectionId): Response
    {
        $viewerId = $this->viewer($request);
        $id = Ids::path($connectionId);
        $placeId = $this->connections->placeIdOf($id);
        if ($placeId === null || $this->places->ownedBy($placeId, $viewerId) === null) {
            throw self::notFound();
        }
        $body = $request->json();

        $e = [];
        $from = self::end($body['from'] ?? null);
        $to = self::end($body['to'] ?? null);
        if ($from === null) {
            $e['from'] = Connections::END_MESSAGE;
        }
        if ($to === null) {
            $e['to'] = Connections::END_MESSAGE;
        }
        // 一番上の段のキーは from と to だけ
        if (array_diff(array_map('strval', array_keys($body)), ['from', 'to']) !== []) {
            $e['body'] = self::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || $from === null || $to === null) {
            throw ItemInput::invalid($e);
        }
        $written = $this->write(fn (): array => $this->connections->move($id, $viewerId, $from, $to));
        return Response::json($this->result($written, null), $from === $to ? 200 : 201);
    }

    /**
     * 書き込みの例外を、応答の誤りにする
     *
     * @template T
     * @param \Closure(): T $fn
     * @return T
     */
    private function write(\Closure $fn): array
    {
        try {
            return $fn();
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (InvalidConnection $e) {
            throw ItemInput::invalid($e->fields);
        } catch (PortTaken) {
            throw new HttpError(409, 'PORT_TAKEN', self::TAKEN_MESSAGE);
        } catch (TooManyItems) {
            throw new HttpError(409, 'TOO_MANY', Items::TOO_MANY_MESSAGE);
        } catch (InvalidPlacement $e) {
            // はさんだケーブルを載せる図が、この場所のものでない・無い（ほかの人の図も、同じ文）。Connections が先に確かめるので、起きないはず
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
    }

    /**
     * 応答の本文。結線は書き込みの後に読み直す（warning は、いまのポートから計算する）
     *
     * @param Written $written
     * @return array{connections:list<array<string,mixed>>, item:?array<string,mixed>, definition:?array<string,mixed>}
     */
    private function result(array $written, ?int $definitionId): array
    {
        $item = null;
        $definition = null;
        if ($written['item_id'] !== null && $definitionId !== null) {
            $item = ItemController::item($this->items->find($written['item_id']) ?? throw self::notFound());
            $definition = Graph::definition($this->definitions->find($definitionId) ?? throw self::notFound());
        }
        return ['connections' => $this->connections->byIds($written['connections']), 'item' => $item, 'definition' => $definition];
    }

    /** 本文の端。形が違えば null @return End|null */
    private static function end(mixed $raw): ?array
    {
        if (!is_array($raw) || !self::hasKeys($raw, ['item_id', 'port_id'])) {
            return null;
        }
        $itemId = $raw['item_id'];
        $portId = $raw['port_id'];
        return self::isId($itemId) && self::isId($portId) ? ['item_id' => $itemId, 'port_id' => $portId] : null;
    }

    /**
     * 本文の via。null、{"item_id"}、{"definition_id","x","y"}、{"auto":true,"x","y"} のどれか。
     * auto は、合う汎用のケーブルをサーバが選ぶ（作ったケーブルを、x、y の位置で図に載せる）
     *
     * @return array{item_id:int}|array{definition_id:int, x:int, y:int}|array{auto:true, x:int, y:int}|null
     * @throws \InvalidArgumentException
     */
    private static function via(mixed $raw): ?array
    {
        if ($raw === null) {
            return null;
        }
        if (is_array($raw) && self::hasKeys($raw, ['item_id']) && self::isId($raw['item_id'])) {
            return ['item_id' => $raw['item_id']];
        }
        if (is_array($raw) && self::hasKeys($raw, ['definition_id', 'x', 'y']) && self::isId($raw['definition_id'])) {
            return ['definition_id' => $raw['definition_id'], 'x' => ItemInput::coord($raw['x']), 'y' => ItemInput::coord($raw['y'])];
        }
        if (is_array($raw) && self::hasKeys($raw, ['auto', 'x', 'y']) && $raw['auto'] === true) {
            return ['auto' => true, 'x' => ItemInput::coord($raw['x']), 'y' => ItemInput::coord($raw['y'])];
        }
        throw new \InvalidArgumentException(Connections::VIA_MESSAGE);
    }

    /**
     * 替わりのケーブル。{"item_id"} か {"definition_id"}
     *
     * @param array<string,mixed> $body
     * @return array{item_id:int}|array{definition_id:int}
     * @throws HttpError 422
     */
    private static function replacement(array $body): array
    {
        if (self::hasKeys($body, ['item_id']) && self::isId($body['item_id'])) {
            return ['item_id' => $body['item_id']];
        }
        if (self::hasKeys($body, ['definition_id']) && self::isId($body['definition_id'])) {
            return ['definition_id' => $body['definition_id']];
        }
        throw ItemInput::invalid(['via' => Connections::VIA_MESSAGE]);
    }

    /** JSON のオブジェクトで、キーがちょうどこれだけか @param array<mixed> $raw @param list<string> $keys */
    private static function hasKeys(array $raw, array $keys): bool
    {
        $have = array_map('strval', array_keys($raw));
        sort($have);
        sort($keys);
        return $have === $keys;
    }

    /** JSON の整数で、1 以上（文字列の "5" や 5.0 は誤り） @phpstan-assert-if-true int $raw */
    private static function isId(mixed $raw): bool
    {
        return is_int($raw) && $raw >= 1;
    }

    private function viewer(Request $request): int
    {
        return $this->auth->requireUser($request)['id'];
    }

    private static function notFound(): HttpError
    {
        return new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
