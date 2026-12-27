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

    /** 利用者に、鍵（期限は $expires）と復元用のキーを付ける */
    private function withSession(int $id, string $expires): void
    {
        $st = $this->pdo->prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
        $st->bindValue(1, random_bytes(32), \PDO::PARAM_LOB);
        $st->bindValue(2, $id, \PDO::PARAM_INT);
        $st->bindValue(3, '2026-01-01 09:00:00');
        $st->bindValue(4, $expires);
        $st->execute();
    }

    private function withRecoveryKey(int $id): void
    {
        $st = $this->pdo->prepare('UPDATE users SET recovery_hash = ?, recovery_created_at = ? WHERE id = ?');
        $st->bindValue(1, random_bytes(32), \PDO::PARAM_LOB);
        $st->bindValue(2, '2026-01-01 09:00:00');
        $st->bindValue(3, $id, \PDO::PARAM_INT);
        $st->execute();
    }

    private function exists(int $id): bool
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE id = $id")->fetchColumn() === 1;
    }

    public function testSweepRemovesUsersNobodyCanReturnTo(): void
    {
        $noSession = $this->users->create()['id'];
        $expired = $this->users->create()['id'];
        $this->withSession($expired, '2026-01-01 10:00:00');
        $alive = $this->users->create()['id'];
        $this->withSession($alive, '2027-01-01 00:00:00');
        $withKey = $this->users->create()['id'];
        $this->withRecoveryKey($withKey);
        (new \App\Places\Places($this->pdo, $this->clock->closure()))->ensureFirst($noSession);
        $this->clock->advance(2 * 3600);
        // 作ったばかり（1 時間以内）の利用者は、まだ鍵を作る前かもしれないので、消さない
        $fresh = $this->users->create()['id'];

        $this->assertSame(2, $this->users->sweep());
        $this->assertFalse($this->exists($noSession));
        $this->assertFalse($this->exists($expired));
        $this->assertTrue($this->exists($alive));
        $this->assertTrue($this->exists($withKey));
        $this->assertTrue($this->exists($fresh));
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
        // 場所と鍵も、外部キーで一緒に消える
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM places WHERE owner_id = $noSession")->fetchColumn());
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM sessions WHERE user_id = $expired")->fetchColumn());
        $this->assertSame(0, $this->users->sweep());
        // 1 時間を過ぎると、鍵の無い利用者は消える（ちょうど 1 時間は、まだ消さない）
        $this->clock->advance(3600);
        $this->assertSame(0, $this->users->sweep());
        $this->clock->advance(1);
        $this->assertSame(1, $this->users->sweep());
        $this->assertFalse($this->exists($fresh));
    }

    public function testSweepRemovesUsersUnusedForTwoYears(): void
    {
        $old = $this->users->create()['id'];
        $this->withSession($old, '2099-01-01 00:00:00');
        $this->withRecoveryKey($old);
        $edge = $this->users->create()['id'];
        $this->withSession($edge, '2099-01-01 00:00:00');
        $this->withRecoveryKey($edge);
        $this->pdo->exec("UPDATE users SET last_seen_at = '2024-01-01 08:59:59' WHERE id = $old");
        $this->pdo->exec("UPDATE users SET last_seen_at = '2024-01-01 09:00:00' WHERE id = $edge");
        // 汎用の定義の持ち主は、古くても消さない
        $this->pdo->exec("UPDATE users SET last_seen_at = '2000-01-01 00:00:00' WHERE system_key = 'generic'");
        $this->assertSame(1, $this->users->sweep());
        $this->assertFalse($this->exists($old));
        $this->assertTrue($this->exists($edge));
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
    }

    public function testSweepRemovesAtMostTheLimit(): void
    {
        for ($i = 0; $i < 25; $i++) {
            $this->users->create();
        }
        $this->clock->advance(2 * 3600);
        $this->assertSame(20, $this->users->sweep());
        $this->assertSame(5, $this->userCount());
        $this->assertSame(3, $this->users->sweep(3));
        $this->assertSame(2, $this->users->sweep());
        $this->assertSame(0, $this->userCount());
    }
}
