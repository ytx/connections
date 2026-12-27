<?php
declare(strict_types=1);

namespace Tests\Review;

use Tests\Places\RecordingPdo;

/**
 * 管理の書き込みの文の順。状態を書く UPDATE を含むトランザクションの最初の文が、定義の行の FOR UPDATE で、
 * 状態（と、Claude の答えでは中身）を読むのは、その後。Claude を呼ぶのは、トランザクションの外
 */
final class ReviewLockOrderTest extends ReviewCase
{
    private RecordingPdo $recording;

    protected function setUp(): void
    {
        parent::setUp();
        $this->recording = RecordingPdo::open();
        $this->kernel = $this->makeKernel(
            [
                'admin' => ['users' => $this->admin['public_id']],
                'review' => ['api_key' => $this->apiKey],
            ],
            function (string $url, array $headers, string $body, int $timeout): array {
                $this->recording->sqls[] = $this->recording->inTransaction() ? 'POST (in transaction)' : 'POST';
                return ($this->reply)();
            },
            fn (): \PDO => $this->recording,
        );
    }

    protected function tearDown(): void
    {
        unset($this->recording);
        parent::tearDown();
    }

    /** @return list<string> 状態を書く UPDATE を含むトランザクションの文（BEGIN の次から、その UPDATE まで） */
    private function writingTransaction(): array
    {
        $sqls = $this->recording->sqls;
        $log = implode("\n", $sqls);
        $writes = array_keys(preg_grep('/UPDATE definitions SET publish_state/', $sqls) ?: []);
        $this->assertCount(1, $writes, $log);
        $begins = array_filter(array_keys($sqls, 'BEGIN', true), static fn (int $i): bool => $i < $writes[0]);
        $this->assertNotEmpty($begins, $log);
        $start = max($begins);
        return array_slice($sqls, $start + 1, $writes[0] - $start);
    }

    public function testDecideLocksTheDefinitionRowFirst(): void
    {
        $id = (int) $this->pendingOf('a')['id'];
        $this->recording->sqls = [];
        $res = $this->decide($id, ['decision' => 'reject', 'reason' => '宣伝です']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $tx = $this->writingTransaction();
        $log = implode("\n", $tx);
        $this->assertMatchesRegularExpression('/FROM definitions WHERE id = \? AND generic_key IS NULL FOR UPDATE/', $tx[0], $log);
        // 見た中身と同じかの読み直し（定義の行とポート）は、ロックの後、書く前
        $this->assertMatchesRegularExpression('/SELECT \* FROM definitions WHERE id = \?$/', $tx[1], $log);
        $this->assertMatchesRegularExpression('/FROM definition_ports WHERE definition_id = \?/', $tx[2], $log);
        $this->assertCount(4, $tx, $log);
        // 場所の行と、利用者の行は、押さえない
        $this->assertSame([], preg_grep('/(places|users)[^;]*FOR (UPDATE|SHARE)/s', $tx), $log);
    }

    public function testAskCallsOutsideTheTransactionAndRereadsAfterTheLock(): void
    {
        $id = (int) $this->pendingOf('a')['id'];
        $this->recording->sqls = [];
        $this->assertSame('published', $this->ask($id)->body['result']);
        $sqls = $this->recording->sqls;
        $log = implode("\n", $sqls);
        $this->assertContains('POST', $sqls, $log);
        $this->assertNotContains('POST (in transaction)', $sqls, $log);
        // 回数の行を書いてから呼ぶ
        $post = array_search('POST', $sqls, true);
        $insert = array_keys(preg_grep('/INSERT INTO review_calls/', $sqls) ?: []);
        $this->assertCount(1, $insert, $log);
        $this->assertLessThan($post, $insert[0], $log);

        $tx = $this->writingTransaction();
        $txLog = implode("\n", $tx);
        $this->assertMatchesRegularExpression('/FROM definitions WHERE id = \? AND generic_key IS NULL FOR UPDATE/', $tx[0], $txLog);
        // 中身（定義の行とポート）の読み直しは、ロックの後、書く前
        $this->assertMatchesRegularExpression('/SELECT \* FROM definitions WHERE id = \?$/', $tx[1], $txLog);
        $this->assertMatchesRegularExpression('/FROM definition_ports WHERE definition_id = \?/', $tx[2], $txLog);
        $this->assertStringStartsWith('UPDATE definitions SET publish_state', end($tx));
        // 書くトランザクションは、呼んだ後に始まる
        $this->assertGreaterThan($post, array_search($tx[0], $sqls, true), $log);
    }
}
