<?php
declare(strict_types=1);

namespace App\Review;

use App\Auth\AccountController;
use App\Config;
use App\Definitions\Definitions;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 管理の API（/api/review/…。区切り 11）。どの経路も、管理者（設定 admin.users）だけ。
 * 管理者でない・鍵が無いときは 404（あることを教えない）。DB には、管理者と分かってからつなぐ（定義の読み書き）
 */
final class ReviewController
{
    /** ページの番号の上限（OFFSET が大きくなりすぎないように） */
    private const MAX_PAGE = 100_000;

    /**
     * @param \Closure(): Reviews $reviews 初めて要るときに作る
     * @param \Closure(): Definitions $definitions 初めて要るときに作る
     * @param \Closure(string, array<string,string>, string, int): array{status:int, body:string, request_id?:?string} $post Claude を呼ぶ POST
     */
    public function __construct(
        private readonly AccountController $auth,
        private readonly Config $config,
        private readonly \Closure $reviews,
        private readonly \Closure $definitions,
        private readonly \Closure $post,
    ) {
    }

    /** GET /review/definitions?state=…&page=N */
    public function list(Request $request): Response
    {
        $this->requireAdmin($request);
        $errors = [];
        $state = $request->query['state'] ?? 'pending';
        if (!is_string($state) || !in_array($state, Reviews::STATES, true)) {
            $errors['state'] = '状態が正しくありません';
        }
        $page = Ids::positive($request->query['page'] ?? '1');
        if ($page === null || $page > self::MAX_PAGE) {
            $errors['page'] = 'ページが正しくありません';
        }
        if ($errors !== []) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', $errors);
        }
        /** @var string $state */
        /** @var int $page */
        $reviews = ($this->reviews)();
        return Response::json([
            'definitions' => $reviews->list($state, $page),
            'counts' => $reviews->counts(),
            'page' => $page,
            'page_size' => Reviews::PAGE_SIZE,
        ]);
    }

    /**
     * POST /review/definitions/{id}/decide。本文 {"decision": "publish"|"reject", "reason": string, "content_hash": string}。
     * content_hash は、一覧で見た中身のハッシュ（64 文字の 16 進）。いまの中身と違えば 409 CHANGED
     */
    public function decide(Request $request, string $rawId): Response
    {
        $this->requireAdmin($request);
        $id = Ids::path($rawId);
        $body = $request->json();
        $errors = [];
        $decision = $body['decision'] ?? null;
        if ($decision !== 'publish' && $decision !== 'reject') {
            $errors['decision'] = '「公開する」か「公開しない」を選んでください';
        }
        $raw = $body['reason'] ?? null;
        $reason = null;
        if ($raw !== null && !is_string($raw)) {
            $errors['reason'] = '理由が正しくありません';
        } elseif ($decision === 'reject') {
            $reason = Verdict::sanitize((string) $raw);
            if ($reason === '') {
                $errors['reason'] = '公開しない理由を入れてください';
            } elseif (mb_strlen($reason) > ClaudeReviewer::REASON_MAX) {
                $errors['reason'] = '理由は ' . ClaudeReviewer::REASON_MAX . ' 文字以内で入れてください';
            }
        }
        $hash = $body['content_hash'] ?? null;
        if (!is_string($hash) || preg_match('/\A[0-9a-f]{64}\z/', $hash) !== 1) {
            $errors['content_hash'] = '見た内容のハッシュが正しくありません';
        }
        if ($errors !== []) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', $errors);
        }
        /** @var string $hash */
        $reviews = ($this->reviews)();
        try {
            $reviews->decide($id, $hash, $decision === 'publish', $reason);
        } catch (NotRequested) {
            throw new HttpError(409, 'NOT_REQUESTED', 'いまは、公開を申し込まれていません');
        } catch (ContentChanged) {
            throw new HttpError(409, 'CHANGED', '持ち主が、内容を直しました。一覧を読み直して、もう一度、確かめてください');
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        }
        return Response::json(['definition' => $reviews->one($id) ?? throw self::notFound()]);
    }

    /**
     * POST /review/definitions/{id}/ask。確認待ちの 1 件を、Claude に見せる。
     * 呼ぶ前に、回数を数えて 1 行を記録する（失敗も 1 回）。呼ぶ間は、トランザクションも、行のロックも持たない。
     * 答えは、行を押さえた後に、まだ確認待ちで、中身が見せたものと同じときだけ書く（違えば、書かずに failed）
     */
    public function ask(Request $request, string $rawId): Response
    {
        $this->requireAdmin($request);
        $id = Ids::path($rawId);
        $apiKey = ReviewSettings::apiKey($this->config);
        if ($apiKey === '') {
            throw new HttpError(409, 'REVIEW_AI_OFF', 'Claude による確認は、使えません（API キーがありません）');
        }
        $definitions = ($this->definitions)();
        $row = $definitions->find($id);
        if ($row === null || $row['generic']) {
            throw self::notFound();
        }
        if ($row['publish_state'] !== 'pending') {
            throw new HttpError(409, 'NOT_PENDING', '確認待ちの定義ではありません');
        }
        $content = $definitions->contentForReview($id) ?? throw self::notFound();
        $shownHash = Definitions::contentHash($content);

        $reviews = ($this->reviews)();
        // 同時の要求で、上限をわずかに超えうることは、許す（設計書 6.6 節）
        if ($reviews->callsInLastDay() >= ReviewSettings::dailyMax($this->config)) {
            throw new HttpError(429, 'REVIEW_AI_LIMIT', '今日の、Claude による確認の回数の上限に達しました');
        }
        $callId = $reviews->startCall();

        $verdict = (new ClaudeReviewer($this->post, $apiKey, ReviewSettings::model($this->config)))->review($content);

        $result = Verdict::FAILED;
        $reason = null;
        $recorded = 'failed';
        try {
            if ($verdict->kind !== Verdict::FAILED) {
                $state = match ($verdict->kind) {
                    Verdict::APPROVE => 'published',
                    Verdict::REJECT => 'rejected',
                    default => 'held',
                };
                $stateReason = $verdict->kind === Verdict::APPROVE || $verdict->reason === '' ? null : $verdict->reason;
                if ($reviews->applyClaude($id, $shownHash, $state, $stateReason)) {
                    $result = $recorded = $state;
                    $reason = $stateReason;
                } else {
                    // 見せている間に、持ち主が直した・やめた・消した。確認待ちなら、次の回に、また見せる
                    $recorded = 'stale';
                }
            }
        } finally {
            $this->finishCall($reviews, $callId, $recorded, $verdict);
        }
        return Response::json(['result' => $result, 'reason' => $reason]);
    }

    /** 登録の無いメソッド。管理者には 405、ほかは無い経路と同じ 404（あることを教えない） */
    public function methodNotAllowed(Request $request): Response
    {
        $this->requireAdmin($request);
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', '許可されていないメソッドです');
    }

    /** 呼んだ回の結果を書く。書けなくても、答えは返す（回数は、すでに数えてある） */
    private function finishCall(Reviews $reviews, int $callId, string $result, Verdict $verdict): void
    {
        try {
            $reviews->finishCall($callId, $result, $verdict->inputTokens, $verdict->outputTokens);
        } catch (\Throwable $e) {
            error_log(sprintf('review: 呼んだ回の結果を書けません: %s', $e::class));
        }
    }

    /** 管理者でなければ 404（鍵が無い・使えないときも） */
    private function requireAdmin(Request $request): void
    {
        $user = $this->auth->currentUser($request);
        if ($user === null || !$this->auth->isAdmin($user['public_id'])) {
            throw self::notFound();
        }
    }

    private static function notFound(): HttpError
    {
        return new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}
