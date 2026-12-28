<?php
declare(strict_types=1);

namespace Tests\Draft;

use App\Kernel;
use Tests\Definitions\ApiCase;

/**
 * 下書きの API（POST /definitions/draft）のテストの土台。Claude を呼ぶ関数を差し替えた Kernel を使う。
 * 差し替えた関数は、呼ばれた要求を posts に覚え、reply の答えを返す
 */
abstract class DraftCase extends ApiCase
{
    protected string $apiKey;
    /** @var list<array{url:string, headers:array<string,string>, body:string, timeout:int}> */
    protected array $posts = [];
    /** @var \Closure(): array{status:int, body:string, request_id?:?string} Claude の答え（テストが替える） */
    protected \Closure $reply;

    protected function setUp(): void
    {
        parent::setUp();
        // テストの中で作る、ここだけの値
        $this->apiKey = 'sk-ant-test-' . bin2hex(random_bytes(12));
        $this->reply = fn (): array => self::answer(self::known());
        $this->kernel = $this->draftKernel();
    }

    /**
     * @param array<string,mixed> $over 設定の上書き
     * @param ?\Closure(): \PDO $connect
     */
    protected function draftKernel(array $over = [], ?\Closure $connect = null): Kernel
    {
        return $this->makeKernel(
            array_replace_recursive([
                'review' => ['api_key' => $this->apiKey, 'model' => 'claude-haiku-5-5'],
            ], $over),
            function (string $url, array $headers, string $body, int $timeout): array {
                $this->posts[] = ['url' => $url, 'headers' => $headers, 'body' => $body, 'timeout' => $timeout];
                return ($this->reply)();
            },
            $connect,
        );
    }

    /** @param array<string,mixed> $over @return array<string,mixed> 「分かる」答えの JSON */
    protected static function known(array $over = []): array
    {
        return array_replace([
            'known' => true,
            'kind' => 'device',
            'maker' => 'Anker',
            'model' => 'A8381',
            'name' => 'USB ハブ',
            'ports' => [
                ['label' => '入力', 'shape' => 'usb-c', 'gender' => 'female', 'direction' => 'in', 'standard' => 'USB 3.2'],
                ['label' => '出力 1', 'shape' => 'usb-a', 'gender' => 'female', 'direction' => 'none', 'standard' => ''],
            ],
        ], $over);
    }

    /**
     * Messages API の成功の応答。text は JSON にした答え（文字を渡せば、そのまま）
     *
     * @param array<string,mixed>|string $json
     * @return array{status:int, body:string, request_id:string}
     */
    protected static function answer(array|string $json, string $stop = 'end_turn'): array
    {
        $text = is_string($json) ? $json : json_encode($json, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        return ['status' => 200, 'request_id' => 'req_draft1', 'body' => json_encode([
            'id' => 'msg_test', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-haiku-5-5',
            'content' => [['type' => 'text', 'text' => $text]],
            'stop_reason' => $stop, 'stop_sequence' => null,
            'usage' => ['input_tokens' => 900, 'output_tokens' => 300],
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

    /** @param array<string,string>|null $cookies null なら「a」 */
    protected function draft(mixed $text, ?array $cookies = null): \App\Http\Response
    {
        return $this->call('POST', '/definitions/draft', ['text' => $text], $cookies ?? $this->loginAs('a')['cookies']);
    }

    /** 直接、呼んだ回の行を足す（ほかの人の分、古い分） */
    protected function insertCalls(int $userId, int $n, string $calledAt): void
    {
        $st = $this->pdo->prepare("INSERT INTO draft_calls (user_id, called_at, result) VALUES (?, ?, 'ok')");
        for ($i = 0; $i < $n; $i++) {
            $st->execute([$userId, $calledAt]);
        }
    }
}
