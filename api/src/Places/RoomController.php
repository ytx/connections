<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 部屋の API（作る、名前と大きさを変える、消す）。部屋の一覧は、場所の内容（graph）が返す。
 * ほかの人の場所と部屋は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 *
 * @phpstan-import-type Room from Rooms
 */
final class RoomController
{
    public function __construct(
        private readonly Rooms $rooms,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function create(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        $place = $this->places->ownedBy(Ids::path($placeId), $viewerId) ?? throw self::notFound();
        $input = RoomInput::room($request->json());
        try {
            $id = $this->rooms->create($place['id'], $viewerId, $input['name'], $input['width_cm'], $input['depth_cm']);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (TooManyRooms) {
            throw new HttpError(409, 'TOO_MANY', Rooms::TOO_MANY_MESSAGE);
        }
        $room = $this->rooms->find($id) ?? throw self::notFound();
        return Response::json(['room' => Graph::room($room)], 201);
    }

    public function update(Request $request, string $roomId): Response
    {
        $viewerId = $this->viewer($request);
        $room = $this->owned(Ids::path($roomId), $viewerId);
        $input = RoomInput::room($request->json());
        try {
            $found = $this->rooms->update($room['id'], $viewerId, $input['name'], $input['width_cm'], $input['depth_cm']);
        } catch (OutOfRoom $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        if (!$found) {
            throw self::notFound();
        }
        $updated = $this->rooms->find($room['id']) ?? throw self::notFound();
        return Response::json(['room' => Graph::room($updated)]);
    }

    public function delete(Request $request, string $roomId): Response
    {
        $viewerId = $this->viewer($request);
        $room = $this->owned(Ids::path($roomId), $viewerId);
        if (!$this->rooms->delete($room['id'], $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /**
     * その人の部屋。部屋 → 場所 → 持ち主、とたどる。ほかの人の部屋、無い部屋 → 404
     *
     * @return Room
     */
    private function owned(int $roomId, int $viewerId): array
    {
        $room = $this->rooms->find($roomId);
        if ($room === null || $this->places->ownedBy($room['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        return $room;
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
