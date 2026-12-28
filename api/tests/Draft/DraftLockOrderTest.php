<?php
declare(strict_types=1);

namespace Tests\Draft;

use Tests\Places\RecordingPdo;
use Tests\TestDb;

/**
 * 下書きの回数の数え方の文の順。利用者の行を FOR UPDATE で押さえてから数え、回数の行を足してからコミットし、
 * Claude は、トランザクションの外で呼ぶ（同じ人の同時の要求で、上限を超えて呼ばない）。結果は、呼んだ後に、その行に書く
 */
final class DraftLockOrderTest extends DraftCase
{
    private RecordingPdo $recording;

    protected function setUp(): void
    {
        parent::setUp();
        $this->recording = RecordingPdo::open();
        $this->kernel = $this->draftKernel([], fn (): \PDO => $this->recording);
        $this->reply = function (): array {
            $this->recording->sqls[] = $this->recording->inTransaction() ? 'POST (in transaction)' : 'POST';
            return self::answer(self::known());
        };
    }

    protected function tearDown(): void
    {
        unset($this->recording);
        parent::tearDown();
    }

    public function testLocksTheUserRowBeforeCountingAndCallsOutsideTheTransaction(): void
    {
        $a = $this->loginAs('a');
        $this->recording->sqls = [];
        $this->assertSame(200, $this->draft('Anker A8381', $a['cookies'])->status);
        $sqls = $this->recording->sqls;
        $log = implode("\n", $sqls);

        $insert = array_keys(preg_grep('/INSERT INTO draft_calls/', $sqls) ?: []);
        $this->assertCount(1, $insert, $log);
        $begins = array_filter(array_keys($sqls, 'BEGIN', true), static fn (int $i): bool => $i < $insert[0]);
        $this->assertNotEmpty($begins, $log);
        $tx = array_slice($sqls, max($begins) + 1, $insert[0] - max($begins));
        $txLog = implode("\n", $tx);
        // 最初の文で、利用者の行を押さえる。数えるのは、その後
        $this->assertMatchesRegularExpression('/FROM users WHERE id = \? FOR UPDATE/', $tx[0], $txLog);
        $this->assertMatchesRegularExpression('/SELECT COUNT\(\*\) FROM draft_calls WHERE user_id = \? AND called_at > \?/', $tx[1], $txLog);
        $this->assertMatchesRegularExpression('/SELECT COUNT\(\*\) FROM draft_calls WHERE called_at > \?/', $tx[2], $txLog);
        $this->assertStringStartsWith('INSERT INTO draft_calls', $tx[3], $txLog);
        $this->assertCount(4, $tx, $txLog);

        // 呼ぶのは、行を足した後、トランザクションの外
        $this->assertContains('POST', $sqls, $log);
        $this->assertNotContains('POST (in transaction)', $sqls, $log);
        $post = array_search('POST', $sqls, true);
        $this->assertGreaterThan($insert[0], $post, $log);
        // 結果は、呼んだ後に、その行へ
        $update = array_keys(preg_grep('/UPDATE draft_calls SET result/', $sqls) ?: []);
        $this->assertCount(1, $update, $log);
        $this->assertGreaterThan($post, $update[0], $log);
    }

    public function testAnotherRequestHoldingTheUserRowMakesThisOneWait(): void
    {
        // 同じ人の、ほかの要求が、利用者の行を押さえている間は、数えることも、呼ぶこともできない
        $a = $this->loginAs('a');
        $other = TestDb::connect();
        // 鍵の確かめ（利用者の行の UPDATE がある）の後、数えるトランザクションを始める直前に、ほかの接続が行を押さえる
        $this->recording->beforeBegin = function () use ($other, $a): void {
            $this->recording->beforeBegin = null;
            $other->beginTransaction();
            $other->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$a['id']]);
        };
        $this->recording->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $this->recording->sqls = [];
        try {
            $res = $this->draft('Anker A8381', $a['cookies']);
            $this->assertSame(500, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
            // 待ったのは、数える前の、利用者の行の FOR UPDATE
            $sqls = $this->recording->sqls;
            $this->assertMatchesRegularExpression('/FROM users WHERE id = \? FOR UPDATE/', (string) end($sqls), implode("\n", $sqls));
            $this->assertSame([], $this->posts, '数えられないときは、呼ばない');
        } finally {
            if ($other->inTransaction()) {
                $other->rollBack();
            }
        }
        $this->assertSame(0, $this->rows('draft_calls'));
    }
}
