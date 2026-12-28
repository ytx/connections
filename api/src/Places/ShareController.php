<?php
declare(strict_types=1);

namespace App\Places;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;

/**
 * 場所の公開リンクの API（区切り 13）。作る・作り直す、無効にする（鍵が要る）と、合言葉で読む（鍵なし）。
 * ほかの人の場所は、あることも教えない（無い場所と同じ 404）。
 * 合言葉の形が違う、無い、無効にされた、は、どれも無い経路と同じ 404。合言葉は、ログにも、エラーの応答にも書かない
 */
final class ShareController
{
    /**
     * @param \Closure(): Places $places
     * @param \Closure(): Graph $graph 形の正しい合言葉が来たときだけ作る（DB につなぐのも、そのとき）
     */
    public function __construct(
        private readonly \Closure $places,
        private readonly \Closure $graph,
        private readonly AccountController $auth,
    ) {
    }

    /** PUT /places/{id}/share。いつも新しい合言葉（前のものは無効） */
    public function share(Request $request, string $id): Response
    {
        $viewerId = $this->auth->requireUser($request)['id'];
        $token = $this->repo()->share(Ids::path($id), $viewerId) ?? throw self::notFound();
        return Response::json(['token' => $token]);
    }

    /** DELETE /places/{id}/share。リンクが無くても 200 */
    public function unshare(Request $request, string $id): Response
    {
        $viewerId = $this->auth->requireUser($request)['id'];
        if (!$this->repo()->unshare(Ids::path($id), $viewerId)) {
            throw self::notFound();
        }
        return Response::json(['ok' => true]);
    }

    /** GET /shared/{token}。鍵（Cookie）を見ない。形が違えば DB を読まずに 404。
     * 404 も、検索に載せない指定を付ける（本文と状態は、無い経路の 404 と同じ） */
    public function show(string $token): Response
    {
        $data = ShareToken::isValid($token) ? ($this->graph)()->loadShared($token) : null;
        if ($data === null) {
            return new Response(404, Kernel::errorResponse(self::notFound())->body, ['X-Robots-Tag' => 'noindex']);
        }
        return new Response(200, $data, ['X-Robots-Tag' => 'noindex', 'Cache-Control' => 'no-store']);
    }

    private function repo(): Places
    {
        return ($this->places)();
    }

    /** 無い経路（Router）と同じ本文 */
    private static function notFound(): HttpError
    {
        return new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
