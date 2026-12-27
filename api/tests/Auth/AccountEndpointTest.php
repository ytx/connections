<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\Sessions;
use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/** 「はじめる」（POST /account）、GET /me、退会（DELETE /account）と、Cookie の鍵の扱い */
final class AccountEndpointTest extends TestCase
{
    private const COOKIE = '__Host-cx_session'; // TestHost::APP_URL は https

    private \PDO $pdo;
    private FakeClock $clock;
    private string $dir;
    private int $pdoCalls = 0;
    private ?string $oldErrorLog = null;
    private string $logPath = '';

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 00:00:00 UTC');
        $this->dir = PrivateDir::create();
        $this->logPath = $this->dir . '/php.log';
        $this->pdoCalls = 0;
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
        unset($this->pdo);
        gc_collect_cycles();
    }

    /** @param array<string,mixed> $over 設定の上書き（深いところは置き換え） */
    private function kernel(array $over = []): Kernel
    {
        // PHPUnit は test の前に error_log を差し替えるので、本体の中で向け直す（ログを画面に出さない）
        $prev = ini_set('error_log', $this->logPath);
        $this->oldErrorLog ??= $prev === false ? '' : $prev;
        return new Kernel(
            new Config(array_replace_recursive(TestDb::values(), $over)),
            function (): \PDO {
                $this->pdoCalls++;
                return TestDb::connect();
            },
            $this->dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $this->clock->closure(),
        );
    }

    /** @param array<string,string> $cookies */
    private function req(string $method, string $path, array $cookies = [], bool $csrf = true): Request
    {
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json'];
        if ($csrf) {
            $headers['x-connections-request'] = '1';
        }
        return new Request($method, $path, [], $headers, '', $cookies);
    }

    private function start(Kernel $k, array $cookies = []): Response
    {
        return $k->handle($this->req('POST', '/account', $cookies));
    }

    private function me(Kernel $k, ?string $token, string $name = self::COOKIE): Response
    {
        return $k->handle($this->req('GET', '/me', $token === null ? [] : [$name => $token]));
    }

    /** @return string Set-Cookie の鍵 */
    private function tokenOf(Response $res, string $name = self::COOKIE): string
    {
        foreach ($res->cookies as $c) {
            if (preg_match('/\A' . preg_quote($name, '/') . '=([^;]*)/', $c, $m) === 1) {
                return $m[1];
            }
        }
        $this->fail('Set-Cookie が無い');
    }

    /** 行の数。users は「はじめる」で作られた行だけ（汎用の定義の持ち主の行は数えない） */
    private function rows(string $table): int
    {
        $where = $table === 'users' ? ' WHERE system_key IS NULL' : '';
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`" . $where)->fetchColumn();
    }

    private function assertError(Response $res, int $status, string $code): void
    {
        $this->assertSame($status, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($code, $res->body['error']['code'] ?? null);
    }

    private function assertClearsCookie(Response $res): void
    {
        $this->assertCount(1, $res->cookies);
        $this->assertStringStartsWith(self::COOKIE . '=;', $res->cookies[0]);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertStringContainsString('; Secure', $res->cookies[0]);
    }

    private function idOf(string $publicId): int
    {
        $st = $this->pdo->prepare('SELECT id FROM users WHERE public_id = ?');
        $st->execute([$publicId]);
        return (int) $st->fetchColumn();
    }

    /** その人の場所と、場所ごとの結線図の名前 @return list<array{0:string, 1:list<string>}> */
    private function placesOf(int $userId): array
    {
        $st = $this->pdo->prepare('SELECT id, name FROM places WHERE owner_id = ? ORDER BY id');
        $st->execute([$userId]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $p) {
            $d = $this->pdo->prepare('SELECT name FROM diagrams WHERE place_id = ? ORDER BY id');
            $d->execute([(int) $p['id']]);
            $out[] = [(string) $p['name'], array_map('strval', $d->fetchAll(\PDO::FETCH_COLUMN))];
        }
        return $out;
    }

    public function testStartCreatesUserFirstPlaceAndCookie(): void
    {
        $this->assertSame('自宅', \App\Places\Places::FIRST_NAME);
        $k = $this->kernel();
        $res = $this->start($k);
        $this->assertSame(201, $res->status);
        $this->assertSame(['user'], array_keys($res->body));
        $this->assertSame(['public_id', 'has_key', 'is_admin'], array_keys($res->body['user']));
        $this->assertMatchesRegularExpression('/\A[0-9a-z]{12}\z/', $res->body['user']['public_id']);
        $this->assertFalse($res->body['user']['has_key']);
        $this->assertFalse($res->body['user']['is_admin']);
        $this->assertCount(1, $res->cookies);
        $this->assertStringStartsWith(self::COOKIE . '=', $res->cookies[0]);
        foreach (['HttpOnly', 'SameSite=Lax', 'Max-Age=34560000', 'Path=/', '; Secure'] as $attr) {
            $this->assertStringContainsString($attr, $res->cookies[0]);
        }
        $token = $this->tokenOf($res);
        $this->assertMatchesRegularExpression('/\A[0-9a-f]{64}\z/', $token);
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
        // 最初の場所「自宅」と、結線図「全体」
        $id = $this->idOf($res->body['user']['public_id']);
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($id));
        $list = $k->handle($this->req('GET', '/places', [self::COOKIE => $token]));
        $this->assertSame(['自宅'], array_column($list->body['places'], 'name'));
        // 内部の id は、応答に入らない
        $this->assertStringNotContainsString('"id"', (string) json_encode($res->body));
        // /me で、同じ利用者
        $me = $this->me($k, $token);
        $this->assertSame(['user' => $res->body['user'], 'accounts_open' => true], $me->body);
    }

    public function testStartTwiceWithoutCookieMakesTwoUsers(): void
    {
        $k = $this->kernel();
        $a = $this->start($k);
        $b = $this->start($k);
        $this->assertSame(201, $a->status);
        $this->assertSame(201, $b->status);
        $this->assertNotSame($a->body['user']['public_id'], $b->body['user']['public_id']);
        $this->assertNotSame($this->tokenOf($a), $this->tokenOf($b));
        $this->assertSame(2, $this->rows('users'));
        $this->assertSame(2, $this->rows('places'));
    }

    public function testStartWithLiveCookieReturnsCurrentUser(): void
    {
        $k = $this->kernel();
        $first = $this->start($k);
        $token = $this->tokenOf($first);
        $again = $this->start($k, [self::COOKIE => $token]);
        $this->assertSame(200, $again->status);
        $this->assertSame($first->body, $again->body);
        $this->assertSame([], $again->cookies);
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
        $this->assertNotNull($this->me($k, $token)->body['user']);
    }

    public function testStartWithDeadCookieMakesNewUserAndDropsOldSession(): void
    {
        $k = $this->kernel();
        $old = $this->tokenOf($this->start($k));
        $this->clock->advance(Sessions::TTL_SECONDS);
        $res = $this->start($k, [self::COOKIE => $old]);
        $this->assertSame(201, $res->status);
        $this->assertNotSame($old, $this->tokenOf($res));
        $this->assertSame(2, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
    }

    public function testCookieNameAndSecureFollowAppUrl(): void
    {
        $k = $this->kernel(['app_url' => 'http://localhost:23408']);
        $res = $k->handle(new Request('POST', '/account', [], ['host' => 'localhost:23408', 'x-connections-request' => '1'], ''));
        $this->assertSame(201, $res->status);
        $this->assertStringStartsWith('cx_session=', $res->cookies[0]);
        $this->assertStringNotContainsString('Secure', $res->cookies[0]);
        // 別の名前の Cookie は受け付けない
        $token = $this->tokenOf($res, 'cx_session');
        $me = $k->handle(new Request('GET', '/me', [], ['host' => 'localhost:23408'], '', ['__Host-cx_session' => $token]));
        $this->assertNull($me->body['user']);
        $me = $k->handle(new Request('GET', '/me', [], ['host' => 'localhost:23408'], '', ['cx_session' => $token]));
        $this->assertNotNull($me->body['user']);
    }

    public function testMeWithoutCookie(): void
    {
        $k = $this->kernel();
        $res = $this->me($k, null);
        $this->assertSame(200, $res->status);
        $this->assertSame(['user' => null, 'accounts_open' => true], $res->body);
        $this->assertSame([], $res->cookies);
        $this->assertSame(0, $this->pdoCalls);   // Cookie が無ければ、DB につながない
    }

    public function testGarbageCookieIsAnonymousAndCleared(): void
    {
        $k = $this->kernel();
        foreach (['x', '<script>', str_repeat('a', 64), strtoupper(str_repeat('a', 64))] as $v) {
            $res = $this->me($k, $v);
            $this->assertSame(200, $res->status);
            $this->assertNull($res->body['user']);
            $this->assertClearsCookie($res);
            // 形の崩れた Cookie では DB に触れない（形が正しい 64 文字の 16 進だけが引く）
            $this->assertSame($v === str_repeat('a', 64) ? 1 : 0, $this->pdoCalls);
            $this->pdoCalls = 0;
        }
    }

    public function testExpiredCookieIsAnonymousAndCleared(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $this->clock->advance(Sessions::TTL_SECONDS);
        $res = $this->me($k, $token);
        $this->assertNull($res->body['user']);
        $this->assertClearsCookie($res);
    }

    public function testSuspendedUserIsAnonymous(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $this->pdo->exec('UPDATE users SET suspended_at = NOW() WHERE system_key IS NULL');
        $res = $this->me($k, $token);
        $this->assertNull($res->body['user']);
        $this->assertClearsCookie($res);
        $this->assertError($k->handle($this->req('GET', '/places', [self::COOKIE => $token])), 401, 'UNAUTHENTICATED');
    }

    public function testIsAdminFollowsAdminUsersSetting(): void
    {
        $plain = $this->kernel();
        $res = $this->start($plain);
        $token = $this->tokenOf($res);
        $publicId = $res->body['user']['public_id'];
        $other = $this->start($plain)->body['user']['public_id'];
        $this->assertFalse($this->me($plain, $token)->body['user']['is_admin']);
        // カンマ区切り。前後の空白は無視する
        $admin = $this->kernel(['admin' => ['users' => " $other , $publicId "]]);
        $this->assertTrue($this->me($admin, $token)->body['user']['is_admin']);
        $this->assertSame(200, $this->start($admin, [self::COOKIE => $token])->status);
        $this->assertTrue($this->start($admin, [self::COOKIE => $token])->body['user']['is_admin']);
        // ほかの人だけの設定、空、区切りだけ、一部だけ合う文字は、管理者でない
        foreach ([$other, '', ',', ' , ', substr($publicId, 0, 11), strtoupper($publicId)] as $raw) {
            $k = $this->kernel(['admin' => ['users' => $raw]]);
            $this->assertFalse($this->me($k, $token)->body['user']['is_admin'], var_export($raw, true));
        }
        // 汎用の定義の持ち主の番号を書いても、だれも管理者にならない（鍵を持てないので）
        $generic = (string) $this->pdo->query("SELECT public_id FROM users WHERE system_key = 'generic'")->fetchColumn();
        $this->assertFalse($this->me($this->kernel(['admin' => ['users' => $generic]]), $token)->body['user']['is_admin']);
    }

    public function testCookieIsRenewedOnlyWhenBelow370Days(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        // 残り 370 日ちょうどまでは、付けない
        $this->clock->advance(30 * 86400);
        $this->assertSame([], $this->me($k, $token)->cookies);
        $this->assertSame([], $k->handle($this->req('GET', '/places', [self::COOKIE => $token]))->cookies);
        // 370 日を切ったら、同じ鍵を、400 日で出し直す（GET /me でも、ほかの経路でも）
        $this->clock->advance(1);
        $res = $k->handle($this->req('GET', '/places', [self::COOKIE => $token]));
        $this->assertSame(200, $res->status);
        $this->assertCount(1, $res->cookies);
        $this->assertSame($token, $this->tokenOf($res));
        $this->assertStringContainsString('Max-Age=34560000', $res->cookies[0]);
        foreach (['HttpOnly', 'SameSite=Lax', 'Path=/', '; Secure'] as $attr) {
            $this->assertStringContainsString($attr, $res->cookies[0]);
        }
        $this->assertSame(
            '2027-03-07 00:00:01',
            (string) $this->pdo->query('SELECT expires_at FROM sessions')->fetchColumn(),
        );
        // 延ばした後は、付けない
        $this->assertSame([], $this->me($k, $token)->cookies);
        // 最初の期限を過ぎても、使える
        $this->clock->advance(371 * 86400);
        $this->assertNotNull($this->me($k, $token)->body['user']);
    }

    public function testMeRenewsCookieToo(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $this->clock->advance(31 * 86400);
        $res = $this->me($k, $token);
        $this->assertNotNull($res->body['user']);
        $this->assertSame($token, $this->tokenOf($res));
    }

    public function testRenewedCookieIsAttachedToErrorResponsesToo(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $this->clock->advance(31 * 86400);
        // 鍵を確かめた後の 404（ほかの人の・無い場所）でも、延ばした期限を Cookie に映す
        $res = $k->handle($this->req('GET', '/places/999999999/graph', [self::COOKIE => $token]));
        $this->assertError($res, 404, 'NOT_FOUND');
        $this->assertSame($token, $this->tokenOf($res));
    }

    public function testLastSeenIsWrittenOncePerDay(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $seen = fn (): string => (string) $this->pdo->query('SELECT last_seen_at FROM users WHERE system_key IS NULL')->fetchColumn();
        $this->assertSame('2026-01-01 00:00:00', $seen());
        $this->clock->advance(23 * 3600);
        $this->me($k, $token);
        $this->assertSame('2026-01-01 00:00:00', $seen());
        $this->clock->advance(3600);
        $this->me($k, $token);
        $this->assertSame('2026-01-02 00:00:00', $seen());
        $this->clock->advance(600);
        $k->handle($this->req('GET', '/places', [self::COOKIE => $token]));
        $this->assertSame('2026-01-02 00:00:00', $seen());
    }

    public function testDeleteAccountRemovesUserAndData(): void
    {
        $k = $this->kernel();
        $res = $this->start($k);
        $token = $this->tokenOf($res);
        $id = $this->idOf($res->body['user']['public_id']);
        $created = $k->handle(new Request('POST', '/definitions', [], ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'], json_encode([
            'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'Dock', 'purchase_url' => null, 'manual_url' => null, 'memo' => '',
            'width_cm' => null, 'depth_cm' => null, 'height_cm' => null, 'cable_length_cm' => null, 'ports' => [],
        ]), [self::COOKIE => $token]));
        $this->assertSame(201, $created->status, json_encode($created->body, JSON_UNESCAPED_UNICODE) ?: '');
        $other = $this->tokenOf($this->start($k));
        $generic = (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn();

        $del = $k->handle($this->req('DELETE', '/account', [self::COOKIE => $token]));
        $this->assertSame(200, $del->status);
        $this->assertSame(['ok' => true], $del->body);
        $this->assertClearsCookie($del);
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE id = $id")->fetchColumn());
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM places WHERE owner_id = $id")->fetchColumn());
        $this->assertSame(0, (int) $this->pdo->query("SELECT COUNT(*) FROM definitions WHERE owner_id = $id")->fetchColumn());
        $this->assertNull($this->me($k, $token)->body['user']);
        // ほかの人と、汎用の定義は残る
        $this->assertNotNull($this->me($k, $other)->body['user']);
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame($generic, (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn());
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
    }

    public function testDeleteAccountWithoutKeyIs401(): void
    {
        $k = $this->kernel();
        $this->assertError($k->handle($this->req('DELETE', '/account')), 401, 'UNAUTHENTICATED');
        $this->assertError($k->handle($this->req('DELETE', '/account', [self::COOKIE => str_repeat('a', 64)])), 401, 'UNAUTHENTICATED');
    }

    public function testGenericOwnerCannotHoldKeyNorBeDeleted(): void
    {
        $k = $this->kernel();
        $genericId = (int) $this->pdo->query("SELECT id FROM users WHERE system_key = 'generic'")->fetchColumn();
        // 汎用の定義の持ち主に、鍵の行を直接作っても、利用者として扱わない
        $token = bin2hex(random_bytes(32));
        $st = $this->pdo->prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
        $st->bindValue(1, hash('sha256', $token, true), \PDO::PARAM_LOB);
        $st->bindValue(2, $genericId, \PDO::PARAM_INT);
        $st->bindValue(3, '2026-01-01 00:00:00');
        $st->bindValue(4, '2027-01-01 00:00:00');
        $st->execute();
        $this->assertNull($this->me($k, $token)->body['user']);
        $this->assertError($k->handle($this->req('DELETE', '/account', [self::COOKIE => $token])), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
    }

    public function testRemovedRoutesAreGone(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $unknown = $k->handle($this->req('POST', '/auth/nope', [self::COOKIE => $token]));
        foreach (['/auth/google', '/auth/dev-login', '/auth/logout'] as $path) {
            $res = $k->handle($this->req('POST', $path, [self::COOKIE => $token]));
            $this->assertError($res, 404, 'NOT_FOUND');
            $this->assertSame($unknown->body, $res->body);
        }
        // /me は GET だけが残る（パスがあるので、ほかのメソッドは 405）
        $this->assertError($k->handle($this->req('DELETE', '/me', [self::COOKIE => $token])), 405, 'METHOD_NOT_ALLOWED');
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
    }

    public function testWritesNeedCsrfHeader(): void
    {
        $k = $this->kernel();
        $token = $this->tokenOf($this->start($k));
        $this->assertError($k->handle($this->req('POST', '/account', [], false)), 403, 'CSRF');
        $this->assertError($k->handle($this->req('POST', '/account', [self::COOKIE => $token], false)), 403, 'CSRF');
        $this->assertError($k->handle($this->req('DELETE', '/account', [self::COOKIE => $token], false)), 403, 'CSRF');
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
    }

    public function testRequireUserThrows401(): void
    {
        $k = $this->kernel();
        try {
            $k->auth()->requireUser($this->req('GET', '/me'));
            $this->fail('HttpError が出るはず');
        } catch (HttpError $e) {
            $this->assertSame(401, $e->status);
            $this->assertSame('UNAUTHENTICATED', $e->errorCode);
        }
        $res = $this->start($k);
        $user = $k->auth()->requireUser($this->req('GET', '/me', [self::COOKIE => $this->tokenOf($res)]));
        $this->assertSame(['id', 'public_id', 'has_key', 'suspended'], array_keys($user));
        $this->assertSame($res->body['user']['public_id'], $user['public_id']);
        $this->assertSame($this->idOf($user['public_id']), $user['id']);
    }

    public function testFailedStartLeavesNoUserAndNoCookie(): void
    {
        // 起きないはずの失敗をまねる（結線図のテーブルが無いので、最初の場所を作れない）
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel();
        error_log('canary');
        $this->pdo->exec('RENAME TABLE diagrams TO diagrams_away');
        try {
            $res = $this->start($k);
        } finally {
            $this->pdo->exec('RENAME TABLE diagrams_away TO diagrams');
        }
        $this->assertError($res, 500, 'INTERNAL');
        $this->assertSame([], $res->cookies);
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
        $this->assertSame(0, $this->rows('places'));
        $this->assertStringContainsString('canary', (string) file_get_contents($log));
    }

    public function testNothingSensitiveIsLogged(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel();
        error_log('canary');
        $res = $this->start($k);
        $token = $this->tokenOf($res);
        $this->clock->advance(31 * 86400);
        $this->assertSame(200, $this->me($k, $token)->status);
        $this->assertSame(200, $k->handle($this->req('DELETE', '/account', [self::COOKIE => $token]))->status);
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('canary', $out);
        foreach ([$token, $res->body['user']['public_id']] as $secret) {
            $this->assertStringNotContainsString($secret, $out);
        }
    }
}
