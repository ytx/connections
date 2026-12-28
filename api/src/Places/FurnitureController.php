<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 家具の API（置く、名前と大きさを変える、消す）。家具の一覧は、場所の内容（graph）が返す。
 * ほかの人の部屋と家具は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 *
 * @phpstan-import-type FurnitureRow from Furniture
 */
final class FurnitureController
{
    public function __construct(
        private readonly Furniture $furniture,
        private readonly Rooms $rooms,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function create(Request $request, string $roomId): Response
    {
        $viewerId = $this->viewer($request);
        $room = $this->rooms->find(Ids::path($roomId));
        if ($room === null || $this->places->ownedBy($room['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        $input = RoomInput::furniture($request->json(), true);
        try {
            $id = $this->furniture->create(
                $room['id'],
                $viewerId,
                $input['name'],
                $input['x_cm'],
                $input['y_cm'],
                $input['width_cm'],
                $input['depth_cm'],
            );
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (TooManyFurniture) {
            throw new HttpError(409, 'TOO_MANY', Furniture::TOO_MANY_MESSAGE);
        } catch (OutOfRoom $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        $created = $this->furniture->find($id) ?? throw self::notFound();
        return Response::json(['furniture' => Graph::furniture($created)], 201);
    }

    public function update(Request $request, string $furnitureId): Response
    {
        $viewerId = $this->viewer($request);
        $f = $this->owned(Ids::path($furnitureId), $viewerId);
        $input = RoomInput::furniture($request->json(), false);
        try {
            $found = $this->furniture->update($f['id'], $viewerId, $input['name'], $input['width_cm'], $input['depth_cm']);
        } catch (OutOfRoom $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        if (!$found) {
            throw self::notFound();
        }
        $updated = $this->furniture->find($f['id']) ?? throw self::notFound();
        return Response::json(['furniture' => Graph::furniture($updated)]);
    }

    public function delete(Request $request, string $furnitureId): Response
    {
        $viewerId = $this->viewer($request);
        $f = $this->owned(Ids::path($furnitureId), $viewerId);
        if (!$this->furniture->delete($f['id'], $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /**
     * その人の家具。家具 → 部屋 → 場所 → 持ち主、とたどる。ほかの人の家具、無い家具 → 404
     *
     * @return FurnitureRow
     */
    private function owned(int $furnitureId, int $viewerId): array
    {
        $f = $this->furniture->find($furnitureId);
        if ($f === null || $this->places->ownedBy($f['place_id'], $viewerId) === null) {
            throw self::notFound();
        }
        return $f;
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
