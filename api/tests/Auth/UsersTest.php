<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\Sessions;
use App\Auth\Users;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

final class UsersTest extends TestCase
{
    private \PDO $pdo;
    private FakeClock $clock;
    private Users $users;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 09:00:00 UTC');
        $this->users = new Users($this->pdo, $this->clock->closure());
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    /** 「はじめる」で作られた行の数（汎用の定義の持ち主の行は数えない） */
    private function userCount(): int
    {
        return (int) $this->pdo->query('SELECT COUNT(*) FROM users WHERE system_key IS NULL')->fetchColumn();
    }

    /** @return array<string,mixed> */
    private function row(int $id): array
    {
        $st = $this->pdo->prepare('SELECT * FROM users WHERE id = ?');
        $st->execute([$id]);
        $row = $st->fetch(\PDO::FETCH_ASSOC);
        $this->assertIsArray($row);
        return $row;
    }

    public function testCreateMakesUserWithPublicId(): void
    {
        $u = $this->users->create();
        $this->assertSame(['id', 'public_id'], array_keys($u));
        $this->assertGreaterThan(0, $u['id']);
        $this->assertMatchesRegularExpression('/\A[0-9a-z]{12}\z/', $u['public_id']);
        $row = $this->row($u['id']);
        $this->assertSame($u['public_id'], $row['public_id']);
        $this->assertNull($row['system_key']);
        $this->assertNull($row['recovery_hash']);
        $this->assertNull($row['recovery_created_at']);
        $this->assertNull($row['suspended_at']);
        $this->assertSame('2026-01-01 09:00:00', $row['created_at']);
        $this->assertSame('2026-01-01 09:00:00', $row['last_seen_at']);
        $this->assertSame(1, $this->userCount());
    }

    public function testEachCreateIsANewUser(): void
    {
        $ids = [];
        $publicIds = [];
        for ($i = 0; $i < 20; $i++) {
            $u = $this->users->create();
            $ids[] = $u['id'];
            $publicIds[] = $u['public_id'];
        }
        $this->assertCount(20, array_unique($ids));
        $this->assertCount(20, array_unique($publicIds));
        $this->assertSame(20, $this->userCount());
    }

    public function testCreateRetriesWhenPublicIdIsTaken(): void
    {
        // 最初の 2 回は、すでにある番号を出す
        $taken = $this->users->create()['public_id'];
        $tries = 0;
        $users = new Users($this->pdo, $this->clock->closure(), function () use ($taken, &$tries): string {
            $tries++;
            return $tries <= 2 ? $taken : 'fresh0000001';
        });
        $u = $users->create();
        $this->assertSame('fresh0000001', $u['public_id']);
        $this->assertSame(3, $tries);
        $this->assertSame(2, $this->userCount());
    }

    public function testCreateGivesUpAfterRepeatedCollisions(): void
    {
        $taken = $this->users->create()['public_id'];
        $users = new Users($this->pdo, $this->clock->closure(), fn (): string => $taken);
        try {
            $users->create();
            $this->fail('例外が出るはず');
        } catch (\RuntimeException $e) {
            $this->assertStringNotContainsString($taken, $e->getMessage());
        }
        $this->assertSame(1, $this->userCount());
    }

    public function testNewPublicIdIsLowercaseAlnum(): void
    {
        for ($i = 0; $i < 200; $i++) {
            $this->assertMatchesRegularExpression('/\A[0-9a-z]{12}\z/', Users::newPublicId());
        }
    }

    public function testTouchWritesOnlyOncePerDay(): void
    {
        $u = $this->users->create();
        // 同じ日のうちは、書き直さない
        $this->clock->advance(3600);
        $this->users->touch($u['id']);
        $this->assertSame('2026-01-01 09:00:00', $this->row($u['id'])['last_seen_at']);
        $this->clock->advance(13 * 3600 + 59 * 60);   // 23:59
        $this->users->touch($u['id']);
        $this->assertSame('2026-01-01 09:00:00', $this->row($u['id'])['last_seen_at']);
        // 日付が替わったら、書く
        $this->clock->advance(60);   // 翌日の 00:00
        $this->users->touch($u['id']);
        $this->assertSame('2026-01-02 00:00:00', $this->row($u['id'])['last_seen_at']);
        $this->clock->advance(3600);
        $this->users->touch($u['id']);
        $this->assertSame('2026-01-02 00:00:00', $this->row($u['id'])['last_seen_at']);
    }

    public function testDeleteRemovesSessions(): void
    {
        $u = $this->users->create();
        $sessions = new Sessions($this->pdo, $this->clock->closure());
        $sessions->create($u['id']);
        $sessions->create($u['id']);
        $this->assertSame(2, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
        $this->users->delete($u['id']);
        $this->assertSame(0, $this->userCount());
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
    }

    public function testDeleteNeverRemovesTheGenericOwner(): void
    {
        $id = (int) $this->pdo->query("SELECT id FROM users WHERE system_key = 'generic'")->fetchColumn();
        $this->assertGreaterThan(0, $id);
        $this->users->delete($id);
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
    }
}
