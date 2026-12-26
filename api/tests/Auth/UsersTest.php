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
        $this->clock = new FakeClock();
        $this->users = new Users($this->pdo, $this->clock->closure());
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    /** ログインで作られた行の数（0019 が入れる汎用の定義の持ち主の行は数えない） */
    private function userCount(): int
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE google_sub <> 'app:generic'")->fetchColumn();
    }

    public function testCreatesUser(): void
    {
        $u = $this->users->upsertFromGoogle('sub-1', 'user@example.com', '太郎', null);
        $this->assertSame(1, $this->userCount());
        $this->assertFalse($u['suspended']);
        $this->assertGreaterThanOrEqual(1, $u['id']);
        $this->assertIsInt($u['id']);
        $this->assertSame(['id', 'email', 'name', 'picture_url', 'suspended'], array_keys($u));
        $this->assertSame('user@example.com', $u['email']);
        $this->assertNull($u['picture_url']);
    }

    public function testSecondLoginUpdatesProfile(): void
    {
        $first = $this->users->upsertFromGoogle('sub-1', 'user@example.com', '太郎', null);
        $this->clock->advance(3600);
        $second = $this->users->upsertFromGoogle('sub-1', 'user@example.com', '次郎', 'https://example.com/p.png');
        $this->assertSame(1, $this->userCount());
        $this->assertSame($first['id'], $second['id']);
        $this->assertSame('次郎', $second['name']);
        $this->assertSame('https://example.com/p.png', $second['picture_url']);
        $row = $this->pdo->query("SELECT created_at, last_login_at FROM users WHERE google_sub = 'sub-1'")->fetch();
        $this->assertSame('2026-01-01 00:00:00', $row['created_at']);
        $this->assertSame('2026-01-01 01:00:00', $row['last_login_at']);
    }

    public function testEmailChangeKeepsSameUser(): void
    {
        $a = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '太郎', null);
        $b = $this->users->upsertFromGoogle('sub-1', 'b@example.com', '太郎', null);
        $this->assertSame($a['id'], $b['id']);
        $this->assertSame('b@example.com', $b['email']);
    }

    public function testSameEmailDifferentSubIsAnotherUser(): void
    {
        $a = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '太郎', null);
        $b = $this->users->upsertFromGoogle('sub-2', 'a@example.com', '太郎', null);
        $this->assertNotSame($a['id'], $b['id']);
    }

    public function testEmojiNameRoundTrips(): void
    {
        $u = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '山田 🔌 太郎', null);
        $this->assertSame('山田 🔌 太郎', $u['name']);
        $this->assertSame('山田 🔌 太郎', (string) $this->pdo->query("SELECT name FROM users WHERE google_sub = 'sub-1'")->fetchColumn());
    }

    public function testUpdateKeepsSuspension(): void
    {
        $u = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '太郎', null);
        $this->pdo->exec("UPDATE users SET suspended_at = '2026-01-01 00:00:00' WHERE google_sub = 'sub-1'");
        $again = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '太郎', null);
        $this->assertSame($u['id'], $again['id']);
        $this->assertTrue($again['suspended']);
        $this->assertSame('2026-01-01 00:00:00', (string) $this->pdo->query("SELECT suspended_at FROM users WHERE google_sub = 'sub-1'")->fetchColumn());
    }

    public function testDeleteRemovesSessions(): void
    {
        $u = $this->users->upsertFromGoogle('sub-1', 'a@example.com', '太郎', null);
        $sessions = new Sessions($this->pdo, $this->clock->closure());
        $sessions->create($u['id']);
        $sessions->create($u['id']);
        $this->assertSame(2, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
        $this->users->delete($u['id']);
        $this->assertSame(0, $this->userCount());
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
    }
}
