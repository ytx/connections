<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 結線図の線のずれの保存の API（PUT /diagrams/{id}/lines）。
 * ほかの人の図は、あることも教えない（無いものと同じ 404）。持ち主を確かめてから本文を読む。
 * 本文の結線の id が、ほかの人のもの・別の場所のもの・無いものは、どれも同じ 422（あるかどうかを教えない）
 */
final class DiagramLineController
{
    public function __construct(
        private readonly DiagramLines $lines,
        private readonly Diagrams $diagrams,
        private readonly Places $places,
        private readonly AccountController $auth,
    ) {
    }

    public function save(Request $request, string $diagramId): Response
    {
        $viewerId = $this->auth->requireUser($request)['id'];
        $id = Ids::path($diagramId);
        $placeId = $this->diagrams->placeIdOf($id);
        if ($placeId === null || $this->places->ownedBy($placeId, $viewerId) === null) {
            throw self::notFound();
        }
        $lines = DiagramLineInput::lines($request->json());
        try {
            $this->lines->save($id, $viewerId, $lines);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        } catch (InvalidPlacement $e) {
            throw ItemInput::invalid([$e->field => $e->getMessage()]);
        }
        return Response::json(['ok' => true]);
    }

    private static function notFound(): HttpError
    {
        return new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
