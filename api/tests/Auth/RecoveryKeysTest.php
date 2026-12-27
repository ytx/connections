<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\RecoveryKeys;
use App\Auth\Users;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

final class RecoveryKeysTest extends TestCase
{
    private \PDO $pdo;
    private FakeClock $clock;
    private RecoveryKeys $keys;
    private Users $users;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 09:00:00 UTC');
        $this->keys = new RecoveryKeys($this->pdo, $this->clock->closure());
        $this->users = new Users($this->pdo, $this->clock->closure());
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    private function storedHash(int $id): ?string
    {
        $v = $this->pdo->query("SELECT recovery_hash FROM users WHERE id = $id")->fetchColumn();
        return $v === null ? null : (string) $v;
    }

    public function testGenerateMakesPrefixedRandomKeys(): void
    {
        $seen = [];
        for ($i = 0; $i < 100; $i++) {
            $key = RecoveryKeys::generate();
            $this->assertMatchesRegularExpression('/\Acxk1_[A-Za-z0-9_-]{43}\z/', $key);
            $this->assertSame($key, RecoveryKeys::normalize($key));
            $seen[$key] = true;
        }
        $this->assertCount(100, $seen);
    }

    public function testNormalizeTrimsAndRejectsWrongShapes(): void
    {
        $key = RecoveryKeys::generate();
        $this->assertSame($key, RecoveryKeys::normalize(" \t$key\r\n"));
        $this->assertSame($key, RecoveryKeys::normalize("$key\n"));
        foreach ([
            '', 'cxk1_', substr($key, 0, -1), $key . 'A', 'cxk2_' . substr($key, 5), strtoupper(substr($key, 0, 5)) . substr($key, 5),
            'cxk1_' . str_repeat('/', 43), 'cxk1_' . str_repeat('A', 42) . '=', 'cxk1_' . str_repeat('A', 42) . 'B',
            "x$key", "$key\nx", substr($key, 0, 20) . ' ' . substr($key, 20),
        ] as $raw) {
            $this->assertNull(RecoveryKeys::normalize($raw), var_export($raw, true));
        }
        // 43 文字目に使えるのは、下位 2 ビットが 0 の文字（A、E、I…）
        $this->assertNotNull(RecoveryKeys::normalize('cxk1_' . str_repeat('A', 42) . 'E'));
    }

    public function testIssueStoresOnlyHashAndReplacesOldKey(): void
    {
        $u = $this->users->create();
        $first = $this->keys->issue($u['id']);
        $this->assertSame(hash('sha256', $first, true), $this->storedHash($u['id']));
        $this->assertSame('2026-01-01 09:00:00', $this->pdo->query("SELECT recovery_created_at FROM users WHERE id = {$u['id']}")->fetchColumn());
        $this->assertSame(['id' => $u['id'], 'public_id' => $u['public_id']], $this->keys->findUser($first));
        $this->clock->advance(60);
        $second = $this->keys->issue($u['id']);
        $this->assertNotSame($first, $second);
        $this->assertNull($this->keys->findUser($first));
        $this->assertSame($u['id'], $this->keys->findUser($second)['id'] ?? null);
        $this->assertSame('2026-01-01 09:01:00', $this->pdo->query("SELECT recovery_created_at FROM users WHERE id = {$u['id']}")->fetchColumn());
    }

    public function testFindUserSkipsSuspendedAndGenericOwner(): void
    {
        $u = $this->users->create();
        $key = $this->keys->issue($u['id']);
        $this->pdo->exec("UPDATE users SET suspended_at = '2026-01-01 09:00:00' WHERE id = {$u['id']}");
        $this->assertNull($this->keys->findUser($key));
        // 汎用の定義の持ち主には、キーを作らない。行にハッシュを直接入れても、見つけない
        $genericId = (int) $this->pdo->query("SELECT id FROM users WHERE system_key = 'generic'")->fetchColumn();
        $this->assertNull($this->keys->issue($genericId));
        $this->assertNull($this->storedHash($genericId));
        $planted = RecoveryKeys::generate();
        $st = $this->pdo->prepare('UPDATE users SET recovery_hash = ? WHERE id = ?');
        $st->bindValue(1, hash('sha256', $planted, true), \PDO::PARAM_LOB);
        $st->bindValue(2, $genericId, \PDO::PARAM_INT);
        $st->execute();
        $this->assertNull($this->keys->findUser($planted));
    }

    public function testSameHashCannotBelongToTwoUsers(): void
    {
        $a = $this->users->create();
        $b = $this->users->create();
        $key = $this->keys->issue($a['id']);
        $st = $this->pdo->prepare('UPDATE users SET recovery_hash = ? WHERE id = ?');
        $st->bindValue(1, hash('sha256', $key, true), \PDO::PARAM_LOB);
        $st->bindValue(2, $b['id'], \PDO::PARAM_INT);
        try {
            $st->execute();
            $this->fail('同じハッシュが 2 人に入った');
        } catch (\PDOException $e) {
            $this->assertSame('23000', $e->getCode());
            $this->assertSame(1062, (int) ($e->errorInfo[1] ?? 0));
        }
        $this->assertSame($a['id'], $this->keys->findUser($key)['id'] ?? null);
    }
}
