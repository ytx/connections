<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\Sessions;
use App\Auth\Users;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

final class SessionsTest extends TestCase
{
    private \PDO $pdo;
    private FakeClock $clock;
    private Sessions $sessions;
    /** @var array{id:int,email:string,name:string,picture_url:?string,suspended:bool} */
    private array $user;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock();
        $this->sessions = new Sessions($this->pdo, $this->clock->closure());
        $this->user = (new Users($this->pdo, $this->clock->closure()))
            ->upsertFromGoogle('sub-1', 'user@example.com', '太郎', 'https://example.com/p.png');
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    public function testCreateReturns64HexAndStoresOnlyHash(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $token);
        $hash = (string) $this->pdo->query('SELECT token_hash FROM sessions')->fetchColumn();
        $this->assertSame(32, strlen($hash));
        $this->assertSame(hash('sha256', $token, true), $hash);
        $this->assertNotSame($token, bin2hex($hash));
        $row = $this->pdo->query('SELECT * FROM sessions')->fetch();
        foreach ($row as $value) {
            $this->assertStringNotContainsString($token, (string) $value);
        }
        $this->assertSame('2026-01-01 00:00:00', $row['created_at']);
        $this->assertSame('2026-01-31 00:00:00', $row['expires_at']);
    }

    public function testFindUserReturnsUser(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->assertSame($this->user, $this->sessions->findUser($token));
    }

    public function testUnknownTokenIsNull(): void
    {
        $this->sessions->create($this->user['id']);
        $this->assertNull($this->sessions->findUser(str_repeat('a', 64)));
    }

    public function testMalformedTokenIsNull(): void
    {
        $this->sessions->create($this->user['id']);
        foreach (['', 'abc', str_repeat('z', 64), str_repeat('a', 65), str_repeat('A', 64), str_repeat('a', 64) . "\n"] as $t) {
            $this->assertNull($this->sessions->findUser($t), var_export($t, true));
        }
    }

    public function testExpiredIsNull(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->clock->advance(Sessions::TTL_SECONDS - 1);
        $this->assertNotNull($this->sessions->findUser($token));
        $this->clock->advance(1); // ちょうど 30 日
        $this->assertNull($this->sessions->findUser($token));
        $this->clock->advance(1);
        $this->assertNull($this->sessions->findUser($token));
    }

    public function testDeleteThenFindIsNull(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->sessions->delete($token);
        $this->assertNull($this->sessions->findUser($token));
    }

    public function testDeleteUnknownDoesNotThrow(): void
    {
        $this->sessions->delete(str_repeat('b', 64));
        $this->sessions->delete('not a token');
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
    }

    public function testSuspendedUserIsNull(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->pdo->exec("UPDATE users SET suspended_at = '2026-01-01 00:00:00'");
        $this->assertNull($this->sessions->findUser($token));
    }

    public function testCreateRemovesExpiredRows(): void
    {
        $old = $this->sessions->create($this->user['id']);
        $this->clock->advance(Sessions::TTL_SECONDS + 1);
        $fresh = $this->sessions->create($this->user['id']);
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM sessions WHERE expires_at <= '2026-01-31 00:00:01'")->fetchColumn());
        $this->assertSame(1, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
        $this->assertNull($this->sessions->findUser($old));
        $this->assertNotNull($this->sessions->findUser($fresh));
    }

    public function testTwoSessionsForOneUserAreIndependent(): void
    {
        $a = $this->sessions->create($this->user['id']);
        $b = $this->sessions->create($this->user['id']);
        $this->assertNotSame($a, $b);
        $this->sessions->delete($a);
        $this->assertNull($this->sessions->findUser($a));
        $this->assertNotNull($this->sessions->findUser($b));
    }

    public function testHashWithInvalidUtf8BytesRoundTrips(): void
    {
        // 32 バイトのうち UTF-8 として不正なものが入る合言葉を、何度か試す
        for ($i = 0; $i < 20; $i++) {
            $token = $this->sessions->create($this->user['id']);
            $this->assertNotNull($this->sessions->findUser($token));
        }
        $this->assertSame(20, (int) $this->pdo->query('SELECT COUNT(*) FROM sessions')->fetchColumn());
    }
}
