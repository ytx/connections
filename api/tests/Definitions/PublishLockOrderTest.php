<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Config;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use Tests\Places\RecordingPdo;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/**
 * 公開の状態を変える文の順。公開を申し込む・やめるは、トランザクションの最初の文が定義の行の FOR UPDATE で、状態を読むのも、
 * 書くのも、その後。中身を変える保存で確認待ちに戻すのは、保存と同じトランザクションの中（定義の行とポートの行の FOR UPDATE の後）
 */
final class PublishLockOrderTest extends ApiCase
{
    /** @param array<string,string> $cookies @param array<string,mixed>|null $body @return array{0:Response, 1:list<string>} */
    private function recorded(string $method, string $path, ?array $body, array $cookies): array
    {
        $recording = RecordingPdo::open();
        $dir = PrivateDir::create();
        $kernel = new Kernel(
            new Config(TestDb::values()),
            fn (): \PDO => $recording,
            $dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $this->clock->closure(),
        );
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        try {
            $res = $kernel->handle(new Request($method, $path, [], $headers, $body === null ? '' : json_encode($body, JSON_THROW_ON_ERROR), $cookies));
        } finally {
            PrivateDir::remove($dir);
        }
        return [$res, $recording->sqls];
    }

    /**
     * 公開の状態を書く文を含むトランザクションの文（BEGIN の次から、次の BEGIN の前まで）。書く文がちょうど 1 つあること
     *
     * @param list<string> $sqls
     * @return list<string>
     */
    private function writingTransaction(array $sqls): array
    {
        $log = implode("\n", $sqls);
        $writes = array_keys(preg_grep('/UPDATE definitions SET publish_state/', $sqls) ?: []);
        $this->assertCount(1, $writes, $log);
        $begins = array_keys($sqls, 'BEGIN', true);
        $start = max(array_filter($begins, static fn (int $i): bool => $i < $writes[0]));
        $after = array_filter($begins, static fn (int $i): bool => $i > $writes[0]);
        $end = $after === [] ? count($sqls) : min($after);
        return array_slice($sqls, $start + 1, $end - $start - 1);
    }

    public function testPublishAndUnpublishLockTheDefinitionRowFirst(): void
    {
        $a = $this->loginAs('a');
        $d = $this->create($a['cookies']);
        foreach ([['POST', 'pending'], ['DELETE', 'private']] as [$method, $state]) {
            [$res, $sqls] = $this->recorded($method, "/definitions/{$d['id']}/publish", null, $a['cookies']);
            $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
            $this->assertSame($state, $res->body['definition']['publish']['state']);
            $log = implode("\n", $sqls);
            $tx = $this->writingTransaction($sqls);
            $this->assertMatchesRegularExpression('/FROM definitions WHERE id = \? FOR UPDATE/', $tx[0], $log);
            $writes = array_keys(preg_grep('/UPDATE definitions SET publish_state/', $tx) ?: []);
            $this->assertCount(1, $writes, $log);
            $this->assertGreaterThan(0, $writes[0], $log);
            // 場所の行と、利用者の行は、押さえない
            $this->assertSame([], preg_grep('/(places|users)[^;]*FOR (UPDATE|SHARE)/s', $tx), $log);
        }
    }

    public function testContentChangeReturnsToPendingInsideTheSaveTransaction(): void
    {
        $a = $this->loginAs('a');
        $d = $this->create($a['cookies']);
        $this->publishForTest($d['id']);
        $body = array_intersect_key($d, array_flip(['kind', 'maker', 'model', 'name', 'purchase_url', 'manual_url', 'memo', 'width_cm', 'depth_cm', 'height_cm', 'cable_length_cm', 'version', 'ports']));
        $body['memo'] = '直した';
        [$res, $sqls] = $this->recorded('PUT', "/definitions/{$d['id']}", $body, $a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('pending', $res->body['definition']['publish']['state']);
        $log = implode("\n", $sqls);
        $tx = $this->writingTransaction($sqls);
        $this->assertMatchesRegularExpression('/FROM definitions WHERE id = \? FOR UPDATE/', $tx[0], $log);
        $this->assertMatchesRegularExpression('/FROM definition_ports WHERE definition_id = \? .*FOR UPDATE/', $tx[1], $log);
        $content = array_keys(preg_grep('/UPDATE definitions SET kind = /', $tx) ?: []);
        $publish = array_keys(preg_grep('/UPDATE definitions SET publish_state/', $tx) ?: []);
        $this->assertCount(1, $content, $log);
        $this->assertCount(1, $publish, $log);
        $this->assertGreaterThan($content[0], $publish[0], $log);
    }
}
