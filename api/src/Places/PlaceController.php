<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 場所の API（一覧、登録、名前の変更、削除）。
 * ほかの人の場所は、あることも教えない（無い場所と同じ 404）。
 *
 * @phpstan-import-type Row from Places
 */
final class PlaceController
{
    public const LAST_PLACE_MESSAGE = '場所は、1 つ以上が要ります。最後の場所は消せません';

    public function __construct(
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function list(Request $request): Response
    {
        $viewerId = $this->viewer($request);
        return Response::json(['places' => array_map(self::place(...), $this->places->listByOwner($viewerId))]);
    }

    public function create(Request $request): Response
    {
        $viewerId = $this->viewer($request);
        $name = self::name($request->json());
        try {
            $id = $this->places->create($viewerId, $name);
        } catch (TooManyPlaces) {
            throw new HttpError(409, 'TOO_MANY', '場所は ' . Places::MAX_PER_OWNER . ' 個までです');
        }
        $row = $this->places->ownedBy($id, $viewerId) ?? throw self::notFound();
        return Response::json(['place' => self::place($row)], 201);
    }

    public function update(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        // 持ち主を先に確かめる（ほかの人の場所に誤った名前を送っても、422 ではなく 404）
        $row = $this->owned(Ids::path($id), $viewerId);
        $name = self::name($request->json());
        if (!$this->places->rename($row['id'], $viewerId, $name)) {
            throw self::notFound();
        }
        $updated = $this->places->ownedBy($row['id'], $viewerId) ?? throw self::notFound();
        return Response::json(['place' => self::place($updated)]);
    }

    public function delete(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        $row = $this->owned(Ids::path($id), $viewerId);
        try {
            $deleted = $this->places->delete($row['id'], $viewerId);
        } catch (LastPlace) {
            throw new HttpError(409, 'LAST_PLACE', self::LAST_PLACE_MESSAGE);
        }
        if (!$deleted) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /** @return Row */
    private function owned(int $id, int $viewerId): array
    {
        return $this->places->ownedBy($id, $viewerId) ?? throw self::notFound();
    }

    /** @param array<string,mixed> $body */
    private static function name(array $body): string
    {
        try {
            $name = NameInput::parse($body['name'] ?? null, Places::NAME_MAX, true);
        } catch (\InvalidArgumentException $e) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', ['name' => $e->getMessage()]);
        }
        // $required が true なので null にはならない。型を絞るために書く
        return $name ?? throw new HttpError(422, 'VALIDATION', '入力を確かめてください', ['name' => '名前を入れてください']);
    }

    /**
     * 応答の場所。公開リンクの合言葉（share_token。無ければ null）は、持ち主にしか返らない（自分の場所だけを返すため）
     *
     * @param Row $r
     * @return array{id:int, name:string, item_count:int, updated_at:string, share_token:?string}
     */
    private static function place(array $r): array
    {
        return ['id' => $r['id'], 'name' => $r['name'], 'item_count' => $r['item_count'], 'updated_at' => $r['updated_at'], 'share_token' => $r['share_token']];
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
