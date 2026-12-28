<?php
declare(strict_types=1);

namespace App\Draft;

use App\Auth\AccountController;
use App\Claude\ClaudeClient;
use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Review\ReviewSettings;

/**
 * POST /definitions/draft（鍵が要る。区切り 12。設計書 5.17）。本文 {"text": string}。
 * 入力の文から、Claude が定義の下書きを作る。何も保存しない（回数の行だけを書く）。
 * 200 {"draft": {...}} か {"draft": null, "reason": "unknown"|"refused"|"failed"}。
 * 使えない（キーが無い・上限が 0）は 409 DRAFT_AI_OFF、上限に達したら 429 DRAFT_LIMIT（どちらも Claude を呼ばない）
 */
final class DraftController
{
    /** 入力の文の長さ（前後の空白を除いた文字の数） */
    public const TEXT_MAX = 100;

    /**
     * @param \Closure(): DraftCalls $calls 初めて要るときに作る
     * @param \Closure(string, array<string,string>, string, int): array{status:int, body:string, request_id?:?string} $post Claude を呼ぶ POST
     */
    public function __construct(
        private readonly AccountController $auth,
        private readonly Config $config,
        private readonly \Closure $calls,
        private readonly \Closure $post,
    ) {
    }

    public function draft(Request $request): Response
    {
        $user = $this->auth->requireUser($request);
        if (!DraftSettings::enabled($this->config)) {
            throw new HttpError(409, 'DRAFT_AI_OFF', 'Claude に作ってもらうことは、いまは使えません');
        }
        $text = self::text($request->json()['text'] ?? null);

        // 数えるのは、呼ぶ前（失敗も 1 回）。呼ぶ間は、トランザクションもロックも持たない
        $calls = ($this->calls)();
        $callId = $calls->reserve((int) $user['id'], DraftSettings::userDailyMax($this->config), DraftSettings::dailyMax($this->config));
        if ($callId === null) {
            throw new HttpError(429, 'DRAFT_LIMIT', '今日の、Claude に作ってもらう回数の上限に達しました');
        }

        $client = new ClaudeClient(ReviewSettings::apiKey($this->config), ReviewSettings::model($this->config), $this->post, 'draft');
        $made = (new DraftMaker($client))->make($text);

        try {
            $calls->finish($callId, $made['result'], $made['input_tokens'], $made['output_tokens']);
        } catch (\Throwable $e) {
            // 書けなくても、答えは返す（回数は、すでに数えてある）
            error_log(sprintf('draft: 呼んだ回の結果を書けません: %s', $e::class));
        }
        return Response::json($made['draft'] === null
            ? ['draft' => null, 'reason' => $made['reason']]
            : ['draft' => $made['draft']]);
    }

    /** 入力の文。文字で、正しい UTF-8 で、制御文字が無く、前後の空白を除いて 1〜100 文字。違えば 422 */
    private static function text(mixed $v): string
    {
        $fail = static fn (string $msg): HttpError => new HttpError(422, 'VALIDATION', '入力を確かめてください', ['text' => $msg]);
        if (!is_string($v)) {
            throw $fail('文字で入れてください');
        }
        if (!mb_check_encoding($v, 'UTF-8') || preg_match('/[\x00-\x1F\x7F]|[\x{80}-\x{9F}]/u', $v) === 1) {
            throw $fail('使えない文字が入っています');
        }
        $v = preg_replace('/^[\s\x{3000}]+|[\s\x{3000}]+$/u', '', $v) ?? '';
        if ($v === '') {
            throw $fail('名前や型番を入れてください');
        }
        if (mb_strlen($v) > self::TEXT_MAX) {
            throw $fail(self::TEXT_MAX . ' 文字以内で入れてください');
        }
        return $v;
    }
}
