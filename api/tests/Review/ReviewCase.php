<?php
declare(strict_types=1);

namespace Tests\Review;

use App\Kernel;
use Tests\Definitions\ApiCase;
use Tests\TestDb;

/**
 * 管理の API（/review/…）のテストの土台。「admin」を管理者にし、Claude を呼ぶ関数を差し替えた Kernel を使う。
 * 差し替えた関数は、呼ばれた要求を posts に覚え、reply の答えを返す
 */
abstract class ReviewCase extends ApiCase
{
    protected string $apiKey;
    /** @var array{id:int, public_id:string, cookies:array<string,string>} */
    protected array $admin;
    /** @var list<array{url:string, headers:array<string,string>, body:string, timeout:int}> */
    protected array $posts = [];
    /** @var \Closure(): array{status:int, body:string, request_id?:?string} Claude の答え（テストが替える） */
    protected \Closure $reply;
    /** 本体（Kernel）が使う接続。呼ぶ間に、トランザクションを開いていないかを見る */
    protected ?\PDO $kernelPdo = null;

    protected function setUp(): void
    {
        parent::setUp();
        // テストの中で作る、ここだけの値
        $this->apiKey = 'sk-ant-test-' . bin2hex(random_bytes(12));
        $this->admin = $this->loginAs('admin');
        $this->reply = fn (): array => self::answer('approve', '');
        $this->kernel = $this->reviewKernel();
    }

    protected function tearDown(): void
    {
        unset($this->kernelPdo);
        parent::tearDown();
    }

    /** @param array<string,mixed> $over 設定の上書き */
    protected function reviewKernel(array $over = []): Kernel
    {
        return $this->makeKernel(
            array_replace_recursive([
                'admin' => ['users' => 'someone-else, ' . $this->admin['public_id']],
                'review' => ['api_key' => $this->apiKey, 'model' => 'claude-haiku-5-5', 'daily_max' => 200],
            ], $over),
            function (string $url, array $headers, string $body, int $timeout): array {
                $this->posts[] = ['url' => $url, 'headers' => $headers, 'body' => $body, 'timeout' => $timeout];
                return ($this->reply)();
            },
            fn (): \PDO => $this->kernelPdo = TestDb::connect(),
        );
    }

    /** @return array{status:int, body:string, request_id:string} Messages API の成功の応答 */
    protected static function answer(string $verdict, string $reason, string $stop = 'end_turn'): array
    {
        return ['status' => 200, 'request_id' => 'req_ok1', 'body' => json_encode([
            'id' => 'msg_test', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-haiku-5-5',
            'content' => [['type' => 'text', 'text' => json_encode(['verdict' => $verdict, 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]],
            'stop_reason' => $stop, 'stop_sequence' => null,
            'usage' => ['input_tokens' => 1500, 'output_tokens' => 400],
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)];
    }

    /** @return array{status:int, body:string, request_id:string} 誤りの応答 */
    protected static function apiError(int $status, string $type, string $message = 'error'): array
    {
        return ['status' => $status, 'request_id' => 'req_err1', 'body' => json_encode(
            ['type' => 'error', 'error' => ['type' => $type, 'message' => $message]],
            JSON_THROW_ON_ERROR,
        )];
    }

    /** @return array{publish_state:string, publish_reason:?string, publish_decided_at:?string, publish_decided_by:?string, publish_requested_at:?string}|null */
    protected function state(int $id): ?array
    {
        $st = $this->pdo->prepare('SELECT publish_state, publish_reason, publish_decided_at, publish_decided_by, publish_requested_at FROM definitions WHERE id = ?');
        $st->execute([$id]);
        $row = $st->fetch(\PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    /** 状態を、直接書く（申し込みの日時も） */
    protected function setState(int $id, string $state, ?string $reason = null, string $requestedAt = '2026-01-01 00:00:00'): void
    {
        $decided = in_array($state, ['published', 'rejected', 'held'], true);
        $this->pdo->prepare(
            'UPDATE definitions SET publish_state = ?, publish_reason = ?, publish_decided_at = ?, publish_decided_by = ?, publish_requested_at = ? WHERE id = ?'
        )->execute([
            $state,
            $reason,
            $decided ? '2026-01-01 00:00:00' : null,
            $decided ? 'claude' : null,
            $state === 'private' ? null : $requestedAt,
            $id,
        ]);
    }

    /**
     * 名前の利用者が、定義を登録して、公開を申し込む（確認待ち）
     *
     * @param array<string,mixed> $over
     * @return array<string,mixed> 登録した定義の Detail
     */
    protected function pendingOf(string $who, array $over = []): array
    {
        $u = $this->loginAs($who);
        $d = $this->create($u['cookies'], $over);
        $res = $this->call('POST', "/definitions/{$d['id']}/publish", null, $u['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('pending', $res->body['definition']['publish']['state']);
        return $d;
    }

    protected function ask(int $id): \App\Http\Response
    {
        return $this->call('POST', "/review/definitions/$id/ask", null, $this->admin['cookies']);
    }

    /**
     * 管理者が決める。本文に content_hash が無ければ、いまの中身のハッシュを足す（一覧を開いたばかりの管理者）。
     * $withHash が false なら、本文をそのまま送る
     *
     * @param array<string,mixed> $body
     */
    protected function decide(int $id, array $body, bool $withHash = true): \App\Http\Response
    {
        if ($withHash && !array_key_exists('content_hash', $body)) {
            $row = $this->definitionsRepo()->find($id);
            $body['content_hash'] = $row === null ? str_repeat('0', 64) : \App\Definitions\Definitions::contentHash($row);
        }
        return $this->call('POST', "/review/definitions/$id/decide", $body, $this->admin['cookies']);
    }
}
