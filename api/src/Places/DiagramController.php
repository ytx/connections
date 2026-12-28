<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 結線図の API（作る、名前を変える、消す）。図の一覧と、載っている実物は、場所の内容（graph）が返す。
 * ほかの人の場所と図は、あることも教えない（無いものと同じ 404）。
 * 持ち主を確かめてから本文を読む（ほかの人のものに誤った本文を送っても 404）。
 */
final class DiagramController
{
    private const KEYS = ['name'];

    public function __construct(
        private readonly Diagrams $diagrams,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function create(Request $request, string $placeId): Response
    {
        $viewerId = $this->viewer($request);
        $place = $this->places->ownedBy(Ids::path($placeId), $viewerId) ?? throw self::notFound();
        $name = self::name($request->json());
        try {
            $id = $this->diagrams->create($place['id'], $viewerId, $name);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (TooManyDiagrams) {
            throw new HttpError(409, 'TOO_MANY', Diagrams::TOO_MANY_MESSAGE);
        }
        return Response::json(['diagram' => ['id' => $id, 'name' => $name]], 201);
    }

    public function update(Request $request, string $diagramId): Response
    {
        $viewerId = $this->viewer($request);
        $id = $this->owned(Ids::path($diagramId), $viewerId);
        $name = self::name($request->json());
        if (!$this->diagrams->rename($id, $viewerId, $name)) {
            throw self::notFound();
        }
        return Response::json(['diagram' => ['id' => $id, 'name' => $name]]);
    }

    public function delete(Request $request, string $diagramId): Response
    {
        $viewerId = $this->viewer($request);
        $id = $this->owned(Ids::path($diagramId), $viewerId);
        if (!$this->diagrams->delete($id, $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /**
     * 図を作る・名前を変える本文（{"name"}）。名前は 1〜60 文字。一番上の段の、知らないキーは誤り
     *
     * @param array<string,mixed> $body
     * @throws HttpError 422
     */
    private static function name(array $body): string
    {
        $e = [];
        $name = null;
        try {
            $name = NameInput::parse($body['name'] ?? null, Diagrams::NAME_MAX, true);
        } catch (\InvalidArgumentException $ex) {
            $e['name'] = $ex->getMessage();
        }
        if (array_diff(array_map('strval', array_keys($body)), self::KEYS) !== []) {
            $e['body'] = ConnectionController::UNKNOWN_KEY_MESSAGE;
        }
        if ($e !== [] || $name === null) {
            throw ItemInput::invalid($e);
        }
        return $name;
    }

    /** その人の図の id。図 → 場所 → 持ち主、とたどる。ほかの人の図、無い図 → 404 */
    private function owned(int $diagramId, int $viewerId): int
    {
        $placeId = $this->diagrams->placeIdOf($diagramId);
        if ($placeId === null || $this->places->ownedBy($placeId, $viewerId) === null) {
            throw self::notFound();
        }
        return $diagramId;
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
