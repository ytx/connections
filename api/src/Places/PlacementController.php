<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 配置図の API（実物を部屋に置く・外す、部屋の中の位置の保存）。
 * ほかの人の実物と部屋は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 * 置く先の部屋の誤り（ほかの人の部屋、無い部屋、別の場所の部屋）は、どれも同じ 422 の同じ文にする（見分けがつかない）
 */
final class PlacementController
{
    public function __construct(
        private readonly Placement $placement,
        private readonly Items $items,
        private readonly Rooms $rooms,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function place(Request $request, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $item = $this->items->find(Ids::path($itemId));
        if ($item === null || $this->places->ownedBy($item['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        $spot = PlacementInput::placement($request->json());
        try {
            $found = $this->placement->place($item['id'], $viewerId, $spot);
        } catch (InvalidPlacement | OutOfRoom $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        if (!$found) {
            throw self::notFound();
        }
        $placed = $this->items->find($item['id']) ?? throw self::notFound();
        return Response::json(['item' => ItemController::item($placed)]);
    }

    public function layout(Request $request, string $roomId): Response
    {
        $viewerId = $this->viewer($request);
        $room = $this->rooms->find(Ids::path($roomId));
        if ($room === null || $this->places->ownedBy($room['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        $input = PlacementInput::layout($request->json());
        try {
            $found = $this->placement->layout($room['id'], $viewerId, $input['furniture'], $input['items']);
        } catch (InvalidPlacement | OutOfRoom $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        if (!$found) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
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
