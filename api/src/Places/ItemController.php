<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AuthController;
use App\Definitions\Definitions;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 実物の API（置く、名前と長さを変える、消す）と、場所の内容の取得、位置の保存。
 * ほかの人の場所と実物は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 *
 * @phpstan-import-type Found from Items
 * @phpstan-import-type Item from Items
 */
final class ItemController
{
    public function __construct(
        private readonly Items $items,
        private readonly Places $places,
        private readonly Definitions $definitions,
        private readonly Graph $graph,
        private readonly AuthController $auth,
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

        // 定義は、自分のものだけ（隠したものも置ける）。ほかの人の、無い、形が違う、は同じ文にする（あるかを教えない）
        $extra = [];
        $definitionId = $body['definition_id'] ?? null;
        $definition = is_int($definitionId) && $definitionId >= 1 ? $this->definitions->find($definitionId) : null;
        $length = null;
        if ($definition === null || $definition['owner_id'] !== $viewerId) {
            $extra['definition_id'] = ItemInput::DEFINITION_MESSAGE;
            $definition = null;
        } else {
            try {
                $length = ItemInput::cableLength($body['cable_length_cm'] ?? null, $definition['kind']);
            } catch (\InvalidArgumentException $e) {
                $extra['cable_length_cm'] = $e->getMessage();
            }
        }
        $diagramId = null;
        try {
            $diagramId = ItemInput::diagramId($body['diagram_id'] ?? null);
        } catch (\InvalidArgumentException $e) {
            $extra['diagram_id'] = $e->getMessage();
        }
        $input = ItemInput::create($body, $extra);
        // ItemInput::create は、$extra があれば投げる。型を絞るために書く
        if ($definition === null) {
            throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        }

        try {
            $id = $this->items->create($place['id'], $viewerId, $definition['id'], $input['name'], $input['x'], $input['y'], $length, $diagramId);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (\DomainException) {
            // 確かめた後に、定義が消された
            throw ItemInput::invalid(['definition_id' => ItemInput::DEFINITION_MESSAGE]);
        } catch (TooManyItems) {
            throw new HttpError(409, 'TOO_MANY', Items::TOO_MANY_MESSAGE);
        } catch (InvalidPlacement $e) {
            // 図が、この場所のものでない・無い（ほかの人の図も、同じ文）
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        $item = $this->items->find($id) ?? throw self::notFound();
        return Response::json(['item' => self::item($item), 'definition' => Graph::definition($definition)], 201);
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

    public function layout(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        $place = $this->places->ownedBy(Ids::path($placeId), $viewerId) ?? throw self::notFound();
        $positions = ItemInput::layout($request->json());
        try {
            $this->items->layout($place['id'], $viewerId, $positions);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (\DomainException) {
            throw ItemInput::invalid(['items' => 'この場所に無い実物があります。読み込み直してください']);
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
     * 応答の Item（場所の id と種類を除く。場所の内容（graph）の Item と同じキーで、配置図の 5 つを含む）。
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
            'x' => $f['x'],
            'y' => $f['y'],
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
