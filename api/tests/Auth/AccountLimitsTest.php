<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\AccountLimits;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

final class AccountLimitsTest extends TestCase
{
    private const SECRET = 'limits-test-secret';

    private \PDO $pdo;
    private FakeClock $clock;
    private AccountLimits $limits;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 09:00:00 UTC');
        $this->limits = new AccountLimits($this->pdo, $this->clock->closure(), self::SECRET);
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    private function rowCount(): int
    {
        return (int) $this->pdo->query('SELECT COUNT(*) FROM account_attempts')->fetchColumn();
    }

    public function testTableShape(): void
    {
        $cols = $this->pdo->query(
            "SELECT column_name, column_type, is_nullable FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'account_attempts' ORDER BY ordinal_position",
        )->fetchAll(\PDO::FETCH_NUM);
        $this->assertSame(['id', 'kind', 'ip_hash', 'created_at'], array_column($cols, 0));
        $this->assertSame("enum('create','restore_fail')", $cols[1][1]);
        $this->assertSame('binary(32)', $cols[2][1]);
        $this->assertSame(['NO', 'NO', 'NO', 'NO'], array_column($cols, 2));
        $index = $this->pdo->query(
            "SELECT column_name FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'account_attempts' AND index_name <> 'PRIMARY' ORDER BY seq_in_index",
        )->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertSame(['kind', 'ip_hash', 'created_at'], $index);
    }

    public function testStoresOnlyKeyedHashOfIp(): void
    {
        $this->limits->recordCreate('192.0.2.10');
        $this->limits->recordRestoreFailure('192.0.2.10');
        $rows = $this->pdo->query('SELECT kind, ip_hash, created_at FROM account_attempts ORDER BY id')->fetchAll(\PDO::FETCH_NUM);
        $hash = hash_hmac('sha256', '192.0.2.10', self::SECRET, true);
        $this->assertSame([['create', $hash, '2026-01-01 09:00:00'], ['restore_fail', $hash, '2026-01-01 09:00:00']], $rows);
        // 秘密の値が違えば、別のハッシュ
        (new AccountLimits($this->pdo, $this->clock->closure(), 'other'))->recordCreate('192.0.2.10');
        $this->assertSame(2, (int) $this->pdo->query('SELECT COUNT(DISTINCT ip_hash) FROM account_attempts')->fetchColumn());
    }

    public function testCreateAllowsFivePerHourAndTwentyPerDay(): void
    {
        for ($h = 0; $h < 4; $h++) {
            for ($i = 0; $i < 5; $i++) {
                $this->assertTrue($this->limits->allowCreate('192.0.2.10'), "$h:$i");
                $this->limits->recordCreate('192.0.2.10');
            }
            $this->assertFalse($this->limits->allowCreate('192.0.2.10'));
            $this->assertTrue($this->limits->allowCreate('192.0.2.11'));
            // 復元の失敗とは、別に数える
            $this->assertTrue($this->limits->allowRestore('192.0.2.10'));
            $this->clock->advance(3600);
        }
        $this->assertFalse($this->limits->allowCreate('192.0.2.10'));
        $this->clock->advance(20 * 3600 - 1);
        $this->assertFalse($this->limits->allowCreate('192.0.2.10'));
        $this->clock->advance(1);
        $this->assertTrue($this->limits->allowCreate('192.0.2.10'));
    }

    public function testCreateLimitsCanBeGiven(): void
    {
        $limits = new AccountLimits($this->pdo, $this->clock->closure(), self::SECRET, 2, 3);
        $this->assertTrue($limits->allowCreate('192.0.2.10'));
        $limits->recordCreate('192.0.2.10');
        $this->assertTrue($limits->allowCreate('192.0.2.10'));
        $limits->recordCreate('192.0.2.10');
        $this->assertFalse($limits->allowCreate('192.0.2.10'));
        $this->clock->advance(3600);
        $this->assertTrue($limits->allowCreate('192.0.2.10'));
        $limits->recordCreate('192.0.2.10');
        // 1 日に 3 回まで
        $this->assertFalse($limits->allowCreate('192.0.2.10'));
        // 0 は「作れない」
        $none = new AccountLimits($this->pdo, $this->clock->closure(), self::SECRET, 0, 20);
        $this->assertFalse($none->allowCreate('192.0.2.99'));
    }

    public function testRestoreFailureLimitCanBeGiven(): void
    {
        $limits = new AccountLimits($this->pdo, $this->clock->closure(), self::SECRET, 5, 20, 2);
        $this->assertTrue($limits->allowRestore('192.0.2.20'));
        $limits->recordRestoreFailure('192.0.2.20');
        $this->assertTrue($limits->allowRestore('192.0.2.20'));
        $limits->recordRestoreFailure('192.0.2.20');
        $this->assertFalse($limits->allowRestore('192.0.2.20'));
        $this->clock->advance(3600);
        $this->assertTrue($limits->allowRestore('192.0.2.20'));
        // 0 は「復元できない」
        $none = new AccountLimits($this->pdo, $this->clock->closure(), self::SECRET, 5, 20, 0);
        $this->assertFalse($none->allowRestore('192.0.2.98'));
    }

    public function testRestoreAllowsTenFailuresPerHour(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->assertTrue($this->limits->allowRestore(''));
            $this->limits->recordRestoreFailure('');
        }
        $this->assertFalse($this->limits->allowRestore(''));
        $this->assertTrue($this->limits->allowRestore('192.0.2.10'));
        $this->assertTrue($this->limits->allowCreate(''));
        $this->clock->advance(3599);
        $this->assertFalse($this->limits->allowRestore(''));
        $this->clock->advance(1);
        $this->assertTrue($this->limits->allowRestore(''));
    }

    public function testPurgeOldRemovesRowsOlderThanTwoDays(): void
    {
        $this->limits->recordCreate('192.0.2.10');
        $this->limits->recordRestoreFailure('192.0.2.11');
        $this->clock->advance(2 * 86400);
        $this->limits->recordCreate('192.0.2.12');
        // 書くだけでは消さない（消すのは、数えて書くトランザクションの外で、purgeOld が行う）
        $this->clock->advance(1);
        $this->limits->recordRestoreFailure('192.0.2.12');
        $this->assertSame(4, $this->rowCount());
        $this->clock->advance(-1);
        $this->limits->purgeOld();
        $this->assertSame(4, $this->rowCount());   // ちょうど 2 日は、まだ残す
        $this->clock->advance(1);
        $this->limits->purgeOld();
        $this->assertSame(2, $this->rowCount());
    }

    public function testIpv6IsBucketedBySlash64(): void
    {
        $this->limits->recordCreate('2001:db8:aa:bb::1');
        $this->limits->recordCreate('2001:db8:aa:bb:ffff:1:2:3');
        $this->limits->recordCreate('2001:db8:aa:bc::1');
        $this->limits->recordCreate('::ffff:192.0.2.9');
        $this->limits->recordCreate('192.0.2.9');
        $this->limits->recordCreate('not an address');
        $hashes = $this->pdo->query('SELECT ip_hash FROM account_attempts ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertSame($hashes[0], $hashes[1]);
        $this->assertNotSame($hashes[0], $hashes[2]);
        $this->assertSame($hashes[3], $hashes[4]);
        $this->assertSame(hash_hmac('sha256', '192.0.2.9', self::SECRET, true), $hashes[4]);
        $this->assertSame(hash_hmac('sha256', 'not an address', self::SECRET, true), $hashes[5]);
        $this->assertCount(4, array_unique($hashes));
    }
}
