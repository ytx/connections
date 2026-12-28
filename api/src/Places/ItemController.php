<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Definitions\DefinitionController;
use App\Definitions\Definitions;
use App\Definitions\SourceUnavailable;
use App\Definitions\TooManyDefinitions;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 実物の API（置く、名前と長さを変える、消す）と、場所の内容の取得。結線図での位置の保存は DiagramItemController。
 * ほかの人の場所と実物は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 * 実物を作るときは、結線図に載せる（diagram_id、x、y）か、配置図の部屋に置く（placement。区切り 9 から）かの、どちらか 1 つ。
 * 定義は、自分の定義（definition_id）か、汎用・ほかの人の公開中の定義（catalog_definition_id。区切り 12）の、どちらか 1 つ。
 * catalog_definition_id では、本文を確かめた後、場所のトランザクションの外で自分の写しを決め（Definitions::copyForPlacing）、
 * その写しの実物を作る。実物を作るのに失敗しても、写しは残す（自分の定義として、害は無い）。
 *
 * @phpstan-import-type Found from Items
 * @phpstan-import-type Item from Items
 * @phpstan-import-type Row from Definitions
 */
final class ItemController
{
    public function __construct(
        private readonly Items $items,
        private readonly Places $places,
        private readonly Definitions $definitions,
        private readonly Graph $graph,
        private readonly AccountController $auth,
        private readonly Placement $placement,
    ) {
    }

    public function graph(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        return Response::json($this->graph->load(Ids::path($placeId), $viewerId) ?? throw self::notFound());
    }

    public function create(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        $place = $this->places->ownedBy(Ids::path($placeId), $viewerId) ?? throw self::notFound();
        $body = $request->json();

        // 定義は、自分のものだけ（隠したものも置ける）。ほかの人の、無い、形が違う、は同じ文にする（あるかを教えない）。
        // catalog_definition_id のときは、使う写し（あれば）か、写しの元を、検査のために読む（写しは、本文を確かめた後に作る）
        $extra = [];
        $choice = ItemInput::definitionChoice($body);
        $definition = null;
        if ($choice !== null) {
            $definition = $choice['catalog'] ? $this->catalogDefinition($choice['id'], $viewerId) : $this->definitions->find($choice['id']);
        }
        $length = null;
        if ($definition === null || ($choice !== null && !$choice['catalog'] && $definition['owner_id'] !== $viewerId)) {
            $extra['definition_id'] = ItemInput::DEFINITION_MESSAGE;
            $definition = null;
        } else {
            try {
                $length = ItemInput::cableLength($body['cable_length_cm'] ?? null, $definition['kind']);
            } catch (\InvalidArgumentException $e) {
                $extra['cable_length_cm'] = $e->getMessage();
            }
        }
        // 本文に placement があれば、配置図から作る（部屋に置き、図には載せない）。無ければ、これまでどおり結線図に載せる
        $placed = array_key_exists('placement', $body);
        if ($placed && $definition !== null && $definition['kind'] === 'cable') {
            $extra['definition_id'] = Placement::CABLE_DEFINITION_MESSAGE;
        }
        if (!$placed && !array_key_exists('diagram_id', $body)) {
            $extra['body'] = ItemInput::ONE_OF_MESSAGE;
        }
        $input = $placed ? ItemInput::createPlaced($body, $extra) : ItemInput::create($body, $extra);
        // ItemInput は、$extra があれば投げる。型を絞るために書く
        if ($definition === null || $choice === null) {
            throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        }
        if ($choice['catalog']) {
            [$definition, $length] = $this->placingCopy($choice['id'], $viewerId, $body, $placed);
        }

        try {
            $id = isset($input['placement'])
                ? $this->placement->create($place['id'], $viewerId, $definition['id'], $input['name'], $input['placement'])
                : $this->items->create($place['id'], $viewerId, $definition['id'], $input['name'], $length, $input['diagram_id'], $input['x'], $input['y']);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (\DomainException) {
            // 確かめた後に、定義が消された
            throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        } catch (TooManyItems) {
            throw new HttpError(409, 'TOO_MANY', Items::TOO_MANY_MESSAGE);
        } catch (InvalidPlacement | OutOfRoom $e) {
            // 図・部屋が、この場所のものでない・無い（ほかの人の図・部屋も、同じ文）。部屋の外の位置。ロックの後に分かったケーブルの定義
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        $item = $this->items->find($id) ?? throw self::notFound();
        return Response::json(['item' => self::item($item), 'definition' => Graph::definition($definition)], 201);
    }

    /**
     * catalog_definition_id の、検査に使う定義。自分の写し（Definitions::placingCopyOf）があれば、それ（元の状態は見ない）。
     * 無ければ、元の定義。ただし、汎用か公開中で、隠されていない、ほかの人のものだけ。そのほかは null（あるかを教えない）
     *
     * @return Row|null
     */
    private function catalogDefinition(int $sourceId, int $viewerId): ?array
    {
        $copyId = $this->definitions->placingCopyOf($viewerId, $sourceId);
        if ($copyId !== null) {
            return $this->definitions->find($copyId);
        }
        $source = $this->definitions->find($sourceId);
        if ($source === null || $source['owner_id'] === $viewerId || $source['hidden'] || $source['publish_state'] !== Definitions::PUBLISHED) {
            return null;
        }
        return $source;
    }

    /**
     * 自分の写しを決め（場所のトランザクションの外）、その定義と、実物のケーブルの長さを返す。
     * 長さと、部屋に置けるかは、写しの種類で確かめ直す（検査の後に、元の種類が変わったとき）
     *
     * @param array<string,mixed> $body
     * @return array{0:Row, 1:?float}
     * @throws HttpError
     */
    private function placingCopy(int $sourceId, int $viewerId, array $body, bool $placed): array
    {
        try {
            $copyId = $this->definitions->copyForPlacing($viewerId, $sourceId);
        } catch (SourceUnavailable) {
            // 確かめた後に、元の定義が、公開をやめた・隠された・消された
            throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        } catch (TooManyDefinitions) {
            // 画面が「実物の上限」の文と取り違えないよう、TOO_MANY とは別のコード
            throw DefinitionController::tooMany('DEFINITIONS_FULL');
        }
        $definition = $this->definitions->find($copyId) ?? throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        if ($placed && $definition['kind'] === 'cable') {
            throw ItemInput::invalid(['definition_id' => Placement::CABLE_DEFINITION_MESSAGE]);
        }
        try {
            $length = ItemInput::cableLength($body['cable_length_cm'] ?? null, $definition['kind']);
        } catch (\InvalidArgumentException $e) {
            throw ItemInput::invalid(['cable_length_cm' => $e->getMessage()]);
        }
        return [$definition, $length];
    }

    public function update(Request $request, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $item = $this->owned(Ids::path($itemId), $viewerId);
        $body = $request->json();

        // 両方の欄を求める（値の null は許す）。欠けた欄を null にすると、名前だけを送ったときに長さが黙って消える
        $e = [];
        $name = null;
        $length = null;
        if (!array_key_exists('name', $body)) {
            $e['name'] = 'この欄を送ってください';
        } else {
            try {
                $name = ItemInput::name($body['name']);
            } catch (\InvalidArgumentException $ex) {
                $e['name'] = $ex->getMessage();
            }
        }
        if (!array_key_exists('cable_length_cm', $body)) {
            $e['cable_length_cm'] = 'この欄を送ってください';
        } else {
            try {
                $length = ItemInput::cableLength($body['cable_length_cm'], $item['kind']);
            } catch (\InvalidArgumentException $ex) {
                $e['cable_length_cm'] = $ex->getMessage();
            }
        }
        if ($e !== []) {
            throw ItemInput::invalid($e);
        }

        if (!$this->items->update($item['id'], $viewerId, $name, $length)) {
            throw self::notFound();
        }
        $updated = $this->items->find($item['id']) ?? throw self::notFound();
        return Response::json(['item' => self::item($updated)]);
    }

    public function delete(Request $request, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $item = $this->owned(Ids::path($itemId), $viewerId);
        if (!$this->items->delete($item['id'], $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /**
     * その人の実物。実物 → 場所 → 持ち主、とたどる。ほかの人の実物、無い実物 → 404
     *
     * @return Found
     */
    private function owned(int $itemId, int $viewerId): array
    {
        $item = $this->items->find($itemId);
        if ($item === null || $this->places->ownedBy($item['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        return $item;
    }

    /**
     * 応答の Item（場所の id と種類を除く。場所の内容（graph）の Item と同じキーで、配置図の 5 つを含む。結線図での位置は持たない）。
     * 結線の API も、作ったケーブルの実物を返すのに使う
     *
     * @param Found $f
     * @return Item
     */
    public static function item(array $f): array
    {
        return [
            'id' => $f['id'],
            'definition_id' => $f['definition_id'],
            'name' => $f['name'],
            'cable_length_cm' => $f['cable_length_cm'],
            'room_id' => $f['room_id'],
            'plan_x_cm' => $f['plan_x_cm'],
            'plan_y_cm' => $f['plan_y_cm'],
            'rotation' => $f['rotation'],
            'height_cm' => $f['height_cm'],
        ];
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
