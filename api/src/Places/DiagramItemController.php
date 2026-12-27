<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 結線図に実物を載せる・外す、図ごとの位置の保存の API。
 * ほかの人の図は、あることも教えない（無いものと同じ 404）。持ち主を確かめてから本文を読む。
 * 本文の実物の id が、ほかの人のもの・別の場所のもの・無いものは、どれも同じ 422（あるかどうかを教えない）
 */
final class DiagramItemController
{
    public function __construct(
        private readonly DiagramItems $diagramItems,
        private readonly Diagrams $diagrams,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function add(Request $request, string $diagramId): Response
    {
        $viewerId = $this->viewer($request);
        $id = $this->owned(Ids::path($diagramId), $viewerId);
        $items = DiagramItemInput::items($request->json());
        $this->write(fn () => $this->diagramItems->add($id, $viewerId, $items));
        return Response::json(['ok' => true]);
    }

    public function remove(Request $request, string $diagramId, string $itemId): Response
    {
        $viewerId = $this->viewer($request);
        $id = $this->owned(Ids::path($diagramId), $viewerId);
        if (!$this->diagramItems->remove($id, $viewerId, Ids::path($itemId))) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    public function layout(Request $request, string $diagramId): Response
    {
        $viewerId = $this->viewer($request);
        $id = $this->owned(Ids::path($diagramId), $viewerId);
        $items = DiagramItemInput::items($request->json());
        $this->write(fn () => $this->diagramItems->layout($id, $viewerId, $items));
        return Response::json(['ok' => true]);
    }

    /** 書き込みの例外を、応答の誤りにする @param \Closure(): void $fn */
    private function write(\Closure $fn): void
    {
        try {
            $fn();
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (InvalidPlacement $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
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
