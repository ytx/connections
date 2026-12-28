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
    /** @var array{id:int, public_id:string} */
    private array $user;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock();
        $this->sessions = new Sessions($this->pdo, $this->clock->closure());
        $this->user = (new Users($this->pdo, $this->clock->closure()))->create();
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
        $this->assertSame('2027-02-05 00:00:00', $row['expires_at']);   // 400 日
    }

    public function testTtlIs400Days(): void
    {
        $this->assertSame(400 * 86400, Sessions::TTL_SECONDS);
        $this->assertSame(34560000, Sessions::TTL_SECONDS);
        $this->assertSame(370 * 86400, Sessions::RENEW_BELOW_SECONDS);
    }

    public function testFindUserReturnsUser(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->assertSame(
            ['id' => $this->user['id'], 'public_id' => $this->user['public_id'], 'has_key' => false, 'suspended' => false],
            $this->sessions->findUser($token),
        );
        // 復元用のキーを持つと、has_key が true
        $st = $this->pdo->prepare('UPDATE users SET recovery_hash = ?, recovery_created_at = ? WHERE id = ?');
        $st->bindValue(1, random_bytes(32), \PDO::PARAM_LOB);
        $st->bindValue(2, '2026-01-01 00:00:00');
        $st->bindValue(3, $this->user['id'], \PDO::PARAM_INT);
        $st->execute();
        $this->assertTrue($this->sessions->findUser($token)['has_key']);
    }

    private function expiresAt(): string
    {
        return (string) $this->pdo->query('SELECT expires_at FROM sessions')->fetchColumn();
    }

    public function testRenewIfShortExtendsOnlyWhenBelow370Days(): void
    {
        $token = $this->sessions->create($this->user['id']);
        // 残り 370 日ちょうどまでは、延ばさない
        $this->clock->advance(30 * 86400);
        $this->assertFalse($this->sessions->renewIfShort($token));
        $this->assertSame('2027-02-05 00:00:00', $this->expiresAt());
        // 370 日を切ったら、いまから 400 日に延ばす
        $this->clock->advance(1);
        $this->assertTrue($this->sessions->renewIfShort($token));
        $this->assertSame('2027-03-07 00:00:01', $this->expiresAt());
        // 延ばした直後は、もう延ばさない
        $this->assertFalse($this->sessions->renewIfShort($token));
        $this->assertNotNull($this->sessions->findUser($token));
    }

    public function testRenewIfShortIgnoresUnknownExpiredAndMalformed(): void
    {
        $token = $this->sessions->create($this->user['id']);
        $this->assertFalse($this->sessions->renewIfShort(str_repeat('a', 64)));
        $this->assertFalse($this->sessions->renewIfShort('not a token'));
        $this->clock->advance(Sessions::TTL_SECONDS);
        // 期限の切れた鍵は、生き返らせない
        $this->assertFalse($this->sessions->renewIfShort($token));
        $this->assertNull($this->sessions->findUser($token));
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
        $this->clock->advance(1); // ちょうど 400 日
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
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM sessions WHERE expires_at <= '2027-02-05 00:00:01'")->fetchColumn());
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
