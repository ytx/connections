<?php
declare(strict_types=1);

namespace Tests\Claude;

use App\Claude\ClaudeClient;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;

/**
 * Claude の Messages API を呼ぶ部品（公開の確認と、定義の下書きが、共に使う）。送る形と、応答の読み方。本物の API は呼ばない
 */
final class ClaudeClientTest extends TestCase
{
    private const SCHEMA = [
        'type' => 'object',
        'properties' => ['answer' => ['type' => 'string']],
        'required' => ['answer'],
        'additionalProperties' => false,
    ];

    private string $dir;
    private string $log;
    private ?string $oldErrorLog = null;
    private string $apiKey;
    /** @var list<array{url:string, headers:array<string,string>, body:string, timeout:int}> */
    private array $posts = [];

    protected function setUp(): void
    {
        $this->dir = PrivateDir::create();
        $this->log = $this->dir . '/php.log';
        $prev = ini_set('error_log', $this->log);
        $this->oldErrorLog = $prev === false ? '' : $prev;
        // テストの中で作る、ここだけの値
        $this->apiKey = 'sk-ant-test-' . bin2hex(random_bytes(12));
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
    }

    /** @param \Closure(): array{status:int, body:string, request_id?:?string} $reply */
    private function client(\Closure $reply, string $model = 'claude-haiku-5-5'): ClaudeClient
    {
        // PHPUnit は setUp の後に error_log を差し替えるので、テストの中で向け直す
        ini_set('error_log', $this->log);
        return new ClaudeClient(
            $this->apiKey,
            $model,
            function (string $url, array $headers, string $body, int $timeout) use ($reply): array {
                $this->posts[] = ['url' => $url, 'headers' => $headers, 'body' => $body, 'timeout' => $timeout];
                return $reply();
            },
        );
    }

    /** @return array{ok:bool, json:?array, kind:string, input_tokens:?int, output_tokens:?int} */
    private function ask(\Closure $reply): array
    {
        return $this->client($reply)->ask('役目の文', '利用者の文', self::SCHEMA, 1234);
    }

    /**
     * @param list<array<string,mixed>> $content
     * @return array{status:int, body:string, request_id:string}
     */
    private static function message(array $content, string $stop = 'end_turn', ?string $type = 'message'): array
    {
        $body = [
            'id' => 'msg_test', 'type' => $type, 'role' => 'assistant', 'model' => 'claude-haiku-5-5',
            'content' => $content, 'stop_reason' => $stop, 'stop_sequence' => null,
            'usage' => ['input_tokens' => 111, 'output_tokens' => 22],
        ];
        if ($type === null) {
            unset($body['type']);
        }
        return ['status' => 200, 'request_id' => 'req_test123', 'body' => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)];
    }

    /** @return array{type:string, text:string} */
    private static function text(string $answer): array
    {
        return ['type' => 'text', 'text' => json_encode(['answer' => $answer], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)];
    }

    /** @return array{status:int, body:string, request_id:string} */
    private static function error(int $status, string $type, string $message = 'something went wrong'): array
    {
        return ['status' => $status, 'request_id' => 'req_err456', 'body' => json_encode(
            ['type' => 'error', 'error' => ['type' => $type, 'message' => $message], 'request_id' => 'req_err456'],
            JSON_THROW_ON_ERROR,
        )];
    }

    public function testSendsTheDocumentedRequest(): void
    {
        $r = $this->ask(fn (): array => self::message([self::text('はい')]));
        $this->assertTrue($r['ok']);
        $this->assertCount(1, $this->posts);
        $post = $this->posts[0];
        $this->assertSame('https://api.anthropic.com/v1/messages', $post['url']);
        $this->assertSame(25, $post['timeout']);
        $this->assertSame(
            ['x-api-key' => $this->apiKey, 'anthropic-version' => '2026-10-21', 'content-type' => 'application/json'],
            $post['headers'],
        );
        $body = json_decode($post['body'], true, 512, JSON_THROW_ON_ERROR);
        $keys = array_keys($body);
        sort($keys);
        // thinking、temperature、top_p、top_k、stream などは送らない
        $this->assertSame(['max_tokens', 'messages', 'model', 'output_config', 'system'], $keys);
        $this->assertSame('claude-haiku-5-5', $body['model']);
        $this->assertSame(1234, $body['max_tokens']);
        $this->assertSame('役目の文', $body['system']);
        $this->assertSame([['role' => 'user', 'content' => '利用者の文']], $body['messages']);
        $this->assertSame(['effort' => 'low', 'format' => ['type' => 'json_schema', 'schema' => self::SCHEMA]], $body['output_config']);
        // API キーは、ヘッダだけ
        $this->assertStringNotContainsString($this->apiKey, $post['body']);
        // 日本語は、そのまま送る（\u の形にしない）
        $this->assertStringContainsString('役目の文', $post['body']);
    }

    public function testModelComesFromTheConstructor(): void
    {
        $this->client(fn (): array => self::message([self::text('はい')]), 'claude-sonnet-5-5')->ask('s', 'u', self::SCHEMA, 10);
        $this->assertSame('claude-sonnet-5-5', json_decode($this->posts[0]['body'], true)['model']);
    }

    public function testOkReturnsTheJsonAndTokens(): void
    {
        $r = $this->ask(fn (): array => self::message([['type' => 'thinking', 'thinking' => '…', 'signature' => 'x'], self::text('はい')]));
        $this->assertSame(['ok' => true, 'json' => ['answer' => 'はい'], 'kind' => 'ok', 'input_tokens' => 111, 'output_tokens' => 22], array_diff_key($r, ['request_id' => true]));
    }

    /** @return iterable<string, array{0:array{status:int, body:string}, 1:string, 2:bool}> 応答、期待する種類、トークンを読めるか */
    public static function failures(): iterable
    {
        yield 'refusal' => [self::message([self::text('はい')], 'refusal'), 'refusal', true];
        yield 'max_tokens' => [self::message([self::text('はい')], 'max_tokens'), 'cut', true];
        yield 'pause_turn' => [self::message([self::text('はい')], 'pause_turn'), 'cut', true];
        yield 'type が message でない' => [self::message([self::text('はい')], 'end_turn', 'completion'), 'bad_response', true];
        yield 'type が無い' => [self::message([self::text('はい')], 'end_turn', null), 'bad_response', true];
        yield 'text が 2 つ' => [self::message([self::text('はい'), self::text('いいえ')]), 'bad_response', true];
        yield 'text が無い' => [self::message([['type' => 'thinking', 'thinking' => '…', 'signature' => 'x']]), 'bad_response', true];
        yield 'content が空' => [self::message([]), 'bad_response', true];
        yield 'text が JSON でない' => [self::message([['type' => 'text', 'text' => 'はい です']]), 'bad_response', true];
        yield 'text が壊れた JSON' => [self::message([['type' => 'text', 'text' => '{"answer": "は']]), 'bad_response', true];
        yield 'text がオブジェクトでない JSON' => [self::message([['type' => 'text', 'text' => '"はい"']]), 'bad_response', true];
        yield '429' => [self::error(429, 'rate_limit_error'), 'http_error', false];
        yield '529' => [self::error(529, 'overloaded_error'), 'http_error', false];
        yield '200 でも誤りの本文' => [self::error(200, 'api_error'), 'http_error', false];
        yield '本文が JSON でない' => [['status' => 502, 'body' => '<html>Bad Gateway</html>'], 'http_error', false];
        yield '200 で本文が JSON でない' => [['status' => 200, 'body' => '{"type":"mess'], 'http_error', false];
    }

    /** @param array{status:int, body:string} $reply */
    #[DataProvider('failures')]
    public function testFailuresHaveAKind(array $reply, string $kind, bool $tokens): void
    {
        $r = $this->ask(fn (): array => $reply);
        $this->assertFalse($r['ok']);
        $this->assertNull($r['json']);
        $this->assertSame($kind, $r['kind']);
        $this->assertSame($tokens ? 111 : null, $r['input_tokens']);
        $this->assertSame($tokens ? 22 : null, $r['output_tokens']);
        $this->assertCount(1, $this->posts, '呼び直さない');
    }

    public function testTimeoutOrNetworkFailure(): void
    {
        $r = $this->ask(fn (): array => throw new \RuntimeException('Operation timed out after 25000 milliseconds ' . $this->apiKey));
        $this->assertSame(['ok' => false, 'json' => null, 'kind' => 'timeout', 'input_tokens' => null, 'output_tokens' => null], array_diff_key($r, ['request_id' => true]));
        $log = (string) @file_get_contents($this->log);
        $this->assertStringContainsString('RuntimeException', $log);
        // 例外の文は書かない（キーなどが入りうる）
        $this->assertStringNotContainsString('timed out', $log);
        $this->assertStringNotContainsString($this->apiKey, $log);
    }

    public function testLogsOnlyStatusTypeAndRequestId(): void
    {
        $secretMessage = 'error message with secret ' . bin2hex(random_bytes(6));
        $this->client(fn (): array => self::error(429, 'rate_limit_error', $secretMessage))->ask('system の秘密', '利用者の秘密の文', self::SCHEMA, 10);
        $this->client(fn (): array => self::message([self::text('答えの秘密の文')], 'max_tokens'))->ask('system の秘密', '利用者の秘密の文', self::SCHEMA, 10);
        $this->client(fn (): array => self::message([['type' => 'text', 'text' => '答えの秘密の文']]))->ask('system の秘密', '利用者の秘密の文', self::SCHEMA, 10);
        $log = (string) @file_get_contents($this->log);
        $this->assertStringContainsString('429', $log);
        $this->assertStringContainsString('rate_limit_error', $log);
        $this->assertStringContainsString('req_err456', $log);
        $this->assertStringContainsString('max_tokens', $log);
        $this->assertStringContainsString('req_test123', $log);
        foreach ([$this->apiKey, $secretMessage, 'system の秘密', '利用者の秘密の文', '答えの秘密の文'] as $secret) {
            $this->assertStringNotContainsString($secret, $log);
        }
    }

    public function testLogValuesAreSanitizedAndOneLine(): void
    {
        $this->ask(fn (): array => [
            'status' => 500,
            'request_id' => "req_1\nINJECTED line",
            'body' => json_encode(['type' => 'error', 'error' => ['type' => "api_error\nINJECTED", 'message' => 'm']], JSON_THROW_ON_ERROR),
        ]);
        $log = (string) @file_get_contents($this->log);
        $this->assertStringNotContainsString("\nINJECTED", $log);
        $this->assertSame(1, substr_count(trim($log), "\n") + 1, $log);
    }

    public function testCurlPostRefusesNonHttps(): void
    {
        if (!extension_loaded('curl')) {
            $this->markTestSkipped('curl が無い');
        }
        $post = ClaudeClient::curlPost();
        // https だけを許すので、つなぐ前に断る（外へは出ない）。例外のコードは curl の誤りの番号
        $this->expectException(\RuntimeException::class);
        $this->expectExceptionCode(CURLE_UNSUPPORTED_PROTOCOL);
        $post('http://127.0.0.1:9/v1/messages', ['content-type' => 'application/json'], '{}', 2);
    }

    public function testBodyOver64KbIsNotRead(): void
    {
        // curl は 64 KB を超えたら読むのをやめる。差し替えた通信が大きな本文を返しても、読まない
        $big = self::message([self::text(str_repeat('あ', 30_000))]);
        $this->assertGreaterThan(65_536, strlen($big['body']));
        $r = $this->ask(fn (): array => $big);
        $this->assertFalse($r['ok']);
        $this->assertSame('http_error', $r['kind']);
        $this->assertNull($r['json']);

        // ちょうど上限までは読む
        $fits = self::message([self::text(str_repeat('a', 65_536 - 400))]);
        $fits['body'] = str_pad($fits['body'], 65_536, ' ');
        $this->assertTrue($this->ask(fn (): array => $fits)['ok']);
    }
}
