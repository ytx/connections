<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

final class AuthEndpointTest extends TestCase
{
    private const CLIENT = 'test-client.apps.googleusercontent.com';
    private const COOKIE = '__Host-cx_session'; // TestHost::APP_URL は https

    private static TestKeys $keys;

    private \PDO $pdo;
    private FakeClock $clock;
    private string $dir;
    private bool $keysDown = false;
    private int $pdoCalls = 0;
    private ?string $oldErrorLog = null;
    private string $logPath = '';

    public static function setUpBeforeClass(): void
    {
        self::$keys = new TestKeys('kid-main');
    }

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 00:00:00 UTC');
        $this->dir = sys_get_temp_dir() . '/auth-ep-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
        $this->logPath = $this->dir . '/php.log';
        $this->keysDown = false;
        $this->pdoCalls = 0;
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
    }

    /** @param array<string,mixed> $over 設定の上書き（深いところは置き換え） */
    private function kernel(array $over = [], ?\Closure $pdoFactory = null): Kernel
    {
        // PHPUnit は test の前に error_log を差し替えるので、本体の中で向け直す（ログを画面に出さない）
        $prev = ini_set('error_log', $this->logPath);
        $this->oldErrorLog ??= $prev === false ? '' : $prev;
        $values = array_replace_recursive(TestDb::values(), $over);
        $fetch = function (): array {
            if ($this->keysDown) {
                throw new \RuntimeException('down');
            }
            return ['status' => 200, 'body' => json_encode(self::$keys->jwks()), 'max_age' => 3600];
        };
        return new Kernel(
            new Config($values),
            $pdoFactory ?? function (): \PDO {
                $this->pdoCalls++;
                return TestDb::connect();
            },
            $this->dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $fetch,
            $this->clock->closure(),
        );
    }

    /** @param array<string,string> $cookies */
    private function req(string $method, string $path, ?string $body = null, array $cookies = [], bool $csrf = true): Request
    {
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json'];
        if ($csrf) {
            $headers['x-connections-request'] = '1';
        }
        return new Request($method, $path, [], $headers, $body ?? '', $cookies);
    }

    /** @param array<string,mixed> $over */
    private function token(array $over = []): string
    {
        $now = $this->clock->closure()()->getTimestamp();
        return self::$keys->sign(array_merge([
            'iss' => 'accounts.google.com',
            'aud' => self::CLIENT,
            'sub' => '1234567890',
            'email' => 'owner@example.com',
            'email_verified' => true,
            'name' => '山田 太郎',
            'picture' => 'https://example.com/p.png',
            'iat' => $now - 10,
            'exp' => $now + 3600,
        ], $over));
    }

    private function google(Kernel $k, string $jwt, array $cookies = []): Response
    {
        return $k->handle($this->req('POST', '/auth/google', json_encode(['credential' => $jwt]), $cookies));
    }

    private function me(Kernel $k, ?string $token, string $name = self::COOKIE): Response
    {
        return $k->handle($this->req('GET', '/me', null, $token === null ? [] : [$name => $token]));
    }

    /** @return string Set-Cookie の合言葉 */
    private function tokenOf(Response $res, string $name = self::COOKIE): string
    {
        foreach ($res->cookies as $c) {
            if (preg_match('/\A' . preg_quote($name, '/') . '=([^;]*)/', $c, $m) === 1) {
                return $m[1];
            }
        }
        $this->fail('Set-Cookie が無い');
    }

    /** 行の数。users は、ログインで作られた行だけ（0019 が入れる汎用の定義の持ち主の行は数えない） */
    private function rows(string $table): int
    {
        $where = $table === 'users' ? " WHERE google_sub <> 'app:generic'" : '';
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`" . $where)->fetchColumn();
    }

    private function assertError(Response $res, int $status, string $code): void
    {
        $this->assertSame($status, $res->status);
        $this->assertSame($code, $res->body['error']['code'] ?? null);
    }

    private function login(Kernel $k, array $over = []): string
    {
        $res = $this->google($k, $this->token($over));
        $this->assertSame(200, $res->status);
        return $this->tokenOf($res);
    }

    public function testMeWithoutCookie(): void
    {
        $res = $this->kernel()->handle($this->req('GET', '/me'));
        $this->assertSame(200, $res->status);
        $this->assertSame(['user' => null, 'google_client_id' => self::CLIENT, 'dev_login' => true], $res->body);
        $this->assertSame([], $res->cookies);
    }

    public function testMeWithoutCookieDoesNotConnectToDb(): void
    {
        $k = $this->kernel();
        $this->assertSame(200, $k->handle($this->req('GET', '/me'))->status);
        $this->assertSame(0, $this->pdoCalls);
    }

    public function testMissingAuthConfigKeysMeanLoginUnavailable(): void
    {
        $values = TestDb::values();
        unset($values['google'], $values['auth']);
        $values['release'] = 'test';
        $k = new Kernel(new Config($values), fn () => TestDb::connect(), $this->dir, fn (string $u, int $t): int => 200, ['default' => 'UTC', 'ini' => ''], null, $this->clock->closure());
        $me = $k->handle($this->req('GET', '/me'));
        $this->assertSame(200, $me->status);
        $this->assertSame('', $me->body['google_client_id']);
        $this->assertError($this->google($k, $this->token()), 503, 'LOGIN_UNAVAILABLE');
        $this->assertSame(200, $k->handle($this->req('GET', '/health'))->status);
    }

    public function testGoogleLoginCreatesUserAndSession(): void
    {
        $k = $this->kernel();
        $res = $this->google($k, $this->token());
        $this->assertSame(200, $res->status);
        $this->assertSame('owner@example.com', $res->body['user']['email']);
        $this->assertSame(['id', 'email', 'name', 'picture_url'], array_keys($res->body['user']));
        $this->assertStringNotContainsString('sub', json_encode($res->body));
        $this->assertStringNotContainsString('1234567890', json_encode($res->body));
        $this->assertCount(1, $res->cookies);
        foreach (['HttpOnly', 'SameSite=Lax', 'Max-Age=2592000', 'Path=/', 'Secure'] as $attr) {
            $this->assertStringContainsString($attr, $res->cookies[0]);
        }
        $token = $this->tokenOf($res);
        $this->assertMatchesRegularExpression('/\A[0-9a-f]{64}\z/', $token);
        $me = $this->me($k, $token);
        $this->assertSame('owner@example.com', $me->body['user']['email']);
        $this->assertSame($res->body['user']['id'], $me->body['user']['id']);
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
    }

    public function testCookieNameAndSecureFollowAppUrl(): void
    {
        $res = $this->google($this->kernel(), $this->token());
        $this->assertStringStartsWith('__Host-cx_session=', $res->cookies[0]);
        $this->assertStringContainsString('; Secure', $res->cookies[0]);

        $k = $this->kernel(['app_url' => 'http://localhost:23408']);
        $req = new Request('POST', '/auth/google', [], ['host' => 'localhost:23408', 'x-connections-request' => '1'], json_encode(['credential' => $this->token()]));
        $res = $k->handle($req);
        $this->assertSame(200, $res->status);
        $this->assertStringStartsWith('cx_session=', $res->cookies[0]);
        $this->assertStringNotContainsString('Secure', $res->cookies[0]);
        // 別の名前の Cookie は受け付けない
        $token = $this->tokenOf($res, 'cx_session');
        $me = $k->handle(new Request('GET', '/me', [], ['host' => 'localhost:23408'], '', ['__Host-cx_session' => $token]));
        $this->assertNull($me->body['user']);
        $me = $k->handle(new Request('GET', '/me', [], ['host' => 'localhost:23408'], '', ['cx_session' => $token]));
        $this->assertNotNull($me->body['user']);
    }

    public function testInvalidCredentialIs401AndCreatesNothing(): void
    {
        $k = $this->kernel();
        $wrongAud = $this->google($k, $this->token(['aud' => 'other.apps.googleusercontent.com']));
        $this->assertError($wrongAud, 401, 'INVALID_CREDENTIAL');
        $garbage = $this->google($k, 'not-a-jwt');
        $this->assertError($garbage, 401, 'INVALID_CREDENTIAL');
        $this->assertSame($wrongAud->body, $garbage->body);
        $this->assertSame([], $wrongAud->cookies);
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
    }

    public function testCredentialMustBeString(): void
    {
        $k = $this->kernel();
        foreach (['{"credential":123}', '{}', 'not json', '{"credential":""}', '{"credential":["a"]}', '{"credential":null}', '[]'] as $body) {
            $res = $k->handle($this->req('POST', '/auth/google', $body));
            $this->assertError($res, 400, 'BAD_REQUEST');
        }
        $res = $k->handle($this->req('POST', '/auth/google', json_encode(['credential' => str_repeat('a', 4097)])));
        $this->assertError($res, 400, 'BAD_REQUEST');
        $this->assertSame(0, $this->rows('users'));
    }

    public function testKeysUnavailableIs503(): void
    {
        $this->keysDown = true;
        $res = $this->google($this->kernel(), $this->token());
        $this->assertError($res, 503, 'LOGIN_UNAVAILABLE');
        $this->assertSame([], $res->cookies);
        $this->assertSame(0, $this->rows('users'));
    }

    public function testEmptyClientIdIs503(): void
    {
        $k = $this->kernel(['google' => ['client_id' => '']]);
        $this->assertError($this->google($k, $this->token()), 503, 'LOGIN_UNAVAILABLE');
        $this->assertSame(0, $this->rows('users'));
        // 本文が不正でも、先に 503
        $this->assertError($k->handle($this->req('POST', '/auth/google', 'x')), 503, 'LOGIN_UNAVAILABLE');
    }

    public function testAllowedEmailsBlocksOthers(): void
    {
        $k = $this->kernel(['auth' => ['allowed_emails' => 'Owner@Example.com , second@example.com']]);
        $ok = $this->google($k, $this->token(['email' => 'owner@example.com']));
        $this->assertSame(200, $ok->status);
        $this->pdo->exec("DELETE FROM users WHERE google_sub <> 'app:generic'");
        $this->assertSame(0, $this->rows('users'));
        $ok2 = $this->google($k, $this->token(['email' => 'Second@example.com', 'sub' => '2']));
        $this->assertSame(200, $ok2->status);
        $this->pdo->exec("DELETE FROM users WHERE google_sub <> 'app:generic'");
        $res = $this->google($k, $this->token(['email' => 'third@example.com', 'sub' => '3']));
        $this->assertError($res, 403, 'NOT_ALLOWED');
        $this->assertSame([], $res->cookies);
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
    }

    public function testSuspendedUserIs403(): void
    {
        $k = $this->kernel();
        $old = $this->login($k);
        $this->pdo->exec('UPDATE users SET suspended_at = NOW()');
        $res = $this->google($k, $this->token());
        $this->assertError($res, 403, 'SUSPENDED');
        $this->assertSame([], $res->cookies);
        $this->assertSame(1, $this->rows('sessions'));   // 新しいセッションは作らない
        $this->assertNull($this->me($k, $old)->body['user']);
    }

    public function testLogoutDeletesSession(): void
    {
        $k = $this->kernel();
        $token = $this->login($k);
        $res = $k->handle($this->req('POST', '/auth/logout', null, [self::COOKIE => $token]));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertStringStartsWith(self::COOKIE . '=;', $res->cookies[0]);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertStringContainsString('; Secure', $res->cookies[0]);
        $this->assertSame(0, $this->rows('sessions'));
        $this->assertNull($this->me($k, $token)->body['user']);
    }

    public function testLogoutWithoutCookieIs200(): void
    {
        $res = $this->kernel()->handle($this->req('POST', '/auth/logout'));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertSame(0, $this->pdoCalls);
    }

    public function testSecondLoginReplacesOldSession(): void
    {
        $k = $this->kernel();
        $first = $this->login($k);
        $res = $this->google($k, $this->token(), [self::COOKIE => $first]);
        $this->assertSame(200, $res->status);
        $second = $this->tokenOf($res);
        $this->assertNotSame($first, $second);
        $this->assertSame(1, $this->rows('sessions'));
        $this->assertNull($this->me($k, $first)->body['user']);
        $this->assertNotNull($this->me($k, $second)->body['user']);
    }

    public function testExpiredCookieIsAnonymous(): void
    {
        $k = $this->kernel();
        $token = $this->login($k);
        $this->clock->advance(31 * 86400);
        $res = $this->me($k, $token);
        $this->assertSame(200, $res->status);
        $this->assertNull($res->body['user']);
        $this->assertCount(1, $res->cookies);
        $this->assertStringStartsWith(self::COOKIE . '=;', $res->cookies[0]);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertStringContainsString('; Secure', $res->cookies[0]);
    }

    public function testGarbageCookieIsAnonymous(): void
    {
        $k = $this->kernel();
        foreach (['x', '<script>', str_repeat('a', 64), strtoupper(str_repeat('a', 64))] as $v) {
            $res = $this->me($k, $v);
            $this->assertSame(200, $res->status);
            $this->assertNull($res->body['user']);
            $this->assertCount(1, $res->cookies);
            $this->assertStringStartsWith(self::COOKIE . '=;', $res->cookies[0]);
            $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
            // 形の崩れた Cookie では DB に触れない（形が正しい 64 文字の 16 進だけが 1 回引く）
            $this->assertSame($v === str_repeat('a', 64) ? 1 : 0, $this->pdoCalls);
            $this->pdoCalls = 0;
        }
    }

    public function testDeleteMeRemovesUser(): void
    {
        $k = $this->kernel();
        $token = $this->login($k);
        $id = $this->me($k, $token)->body['user']['id'];
        $res = $k->handle($this->req('DELETE', '/me', null, [self::COOKIE => $token]));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
        $again = $this->google($k, $this->token());
        $this->assertNotSame($id, $again->body['user']['id']);
    }

    public function testDeleteMeWithoutLoginIs401(): void
    {
        $k = $this->kernel();
        $this->assertError($k->handle($this->req('DELETE', '/me')), 401, 'UNAUTHENTICATED');
        $this->assertError($k->handle($this->req('DELETE', '/me', null, [self::COOKIE => str_repeat('a', 64)])), 401, 'UNAUTHENTICATED');
    }

    public function testWritesNeedCsrfHeader(): void
    {
        $k = $this->kernel();
        $token = $this->login($k);
        foreach ([['POST', '/auth/google'], ['POST', '/auth/logout'], ['DELETE', '/me'], ['POST', '/auth/dev-login']] as [$m, $p]) {
            $res = $k->handle($this->req($m, $p, '{}', [self::COOKIE => $token], false));
            $this->assertError($res, 403, 'CSRF');
        }
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(1, $this->rows('sessions'));
    }

    /** @return array<string,mixed> 汎用の定義の持ち主の行 */
    private function appUser(): array
    {
        $row = $this->pdo->query("SELECT id, email, name, picture_url, created_at, last_login_at FROM users WHERE google_sub = 'app:generic'")->fetch(\PDO::FETCH_ASSOC);
        $this->assertIsArray($row);
        return $row;
    }

    public function testGoogleLoginRejectsAppAndDevSubs(): void
    {
        $k = $this->kernel();
        $before = $this->appUser();
        $this->clock->advance(60);
        foreach (['app:generic', 'app:other', 'dev:owner@example.com', 'dev:'] as $sub) {
            $res = $this->google($k, $this->token(['sub' => $sub]));
            $this->assertError($res, 401, 'INVALID_CREDENTIAL');
            $this->assertSame('ログインできませんでした', $res->body['error']['message']);
            $this->assertSame([], $res->cookies);
        }
        // 汎用の持ち主の行は、メールアドレスも名前もログインの時刻も変わらない。行も増えない
        $this->assertSame($before, $this->appUser());
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
        // ふつうの sub（数字の列）は、これまでどおり通る
        $this->assertSame(200, $this->google($k, $this->token(['sub' => '109876543210987654321']))->status);
        $this->assertSame(1, $this->rows('users'));
    }

    public function testDevLoginCannotBecomeTheGenericOwner(): void
    {
        $k = $this->kernel();
        $before = $this->appUser();
        $res = $this->dev($k, 'app:generic@example.com', 'アプリ');
        $this->assertSame(200, $res->status);
        $this->assertNotSame((int) $before['id'], $res->body['user']['id']);
        $this->assertSame($before, $this->appUser());
        $sub = $this->pdo->prepare('SELECT google_sub FROM users WHERE id = ?');
        $sub->execute([$res->body['user']['id']]);
        $this->assertSame('dev:app:generic@example.com', $sub->fetchColumn());
    }

    private function dev(Kernel $k, mixed $email, mixed $name, array $cookies = []): Response
    {
        return $k->handle($this->req('POST', '/auth/dev-login', json_encode(['email' => $email, 'name' => $name]), $cookies));
    }

    public function testDevLoginWorksInTestEnv(): void
    {
        $k = $this->kernel();
        $res = $this->dev($k, 'User@Example.com', 'テスト');
        $this->assertSame(200, $res->status);
        $this->assertSame('User@Example.com', $res->body['user']['email']);
        $this->assertSame('テスト', $res->body['user']['name']);
        $this->assertNotNull($this->me($k, $this->tokenOf($res))->body['user']);
        $sub = $this->pdo->query("SELECT google_sub FROM users WHERE google_sub <> 'app:generic'")->fetchColumn();
        $this->assertSame('dev:user@example.com', $sub);
        // 絞り込みは dev-login にも掛かる
        $k2 = $this->kernel(['auth' => ['allowed_emails' => 'only@example.com']]);
        $this->assertError($this->dev($k2, 'user2@example.com', 'x'), 403, 'NOT_ALLOWED');
        $this->assertSame(1, $this->rows('users'));
        // 古い Cookie は置き換わる
        $first = $this->tokenOf($res);
        $res2 = $this->dev($k, 'user@example.com', 'テスト', [self::COOKIE => $first]);
        $this->assertNotSame($first, $this->tokenOf($res2));
        $this->assertSame(1, $this->rows('sessions'));
    }

    public function testDevLoginRejectsBadInput(): void
    {
        $k = $this->kernel();
        $bad = [
            [123, 'n'], [null, 'n'], ['', 'n'], ['ab', 'n'], ['a@@b', 'n'], ['@b.c', 'n'], ['a@', 'n'], ['a b@c.d', 'n'],
            ["a@b.c\n", 'n'], ["a\x00@b.c", 'n'], [str_repeat('a', 320) . '@b.c', 'n'], ['a@b@c', 'n'],
            ['a@b.c', ''], ['a@b.c', '   '], ['a@b.c', 123], ['a@b.c', null], ['a@b.c', str_repeat('あ', 256)],
        ];
        foreach ($bad as [$email, $name]) {
            $this->assertError($this->dev($k, $email, $name), 400, 'BAD_REQUEST');
        }
        $this->assertError($k->handle($this->req('POST', '/auth/dev-login', 'nope')), 400, 'BAD_REQUEST');
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(200, $this->dev($k, 'a@b.c', str_repeat('あ', 255))->status);
    }

    public function testDevLoginIs404OutsideDevAndTest(): void
    {
        $unknown = $this->kernel()->handle($this->req('POST', '/auth/nope', '{}'));
        foreach (['staging', 'production', '', 'dev', 'Development'] as $env) {
            $k = $this->kernel(['env' => $env]);
            $res = $this->dev($k, 'user@example.com', 'x');
            $this->assertError($res, 404, 'NOT_FOUND');
            $this->assertSame($unknown->body, $res->body);
            $this->assertFalse($this->me($k, null)->body['dev_login']);
        }
        $values = TestDb::values();
        unset($values['env']);
        $k = new Kernel(new Config($values + ['release' => 'test']), fn () => TestDb::connect(), $this->dir, fn (string $u, int $t): int => 200, ['default' => 'UTC', 'ini' => ''], null, $this->clock->closure());
        $this->assertError($this->dev($k, 'user@example.com', 'x'), 404, 'NOT_FOUND');
        $this->assertFalse($this->me($k, null)->body['dev_login']);
        $this->assertSame(0, $this->rows('users'));
    }

    public function testSessionStopsWorkingWhenEmailLeavesAllowList(): void
    {
        $k = $this->kernel(['auth' => ['allowed_emails' => '']]);
        $token = $this->login($k);
        $strict = $this->kernel(['auth' => ['allowed_emails' => 'someone-else@example.com']]);
        $res = $this->me($strict, $token);
        $this->assertSame(200, $res->status);
        $this->assertNull($res->body['user']);
        $this->assertCount(1, $res->cookies);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertError($strict->handle($this->req('DELETE', '/me', null, [self::COOKIE => $token])), 401, 'UNAUTHENTICATED');
        // セッションは消さない。元の設定に戻せば、また使える
        $this->assertSame(1, $this->rows('sessions'));
        $this->assertSame('owner@example.com', $this->me($k, $token)->body['user']['email']);
    }

    public function testSeparatorOnlyAllowListAllowsNobody(): void
    {
        foreach ([',', ' ', ' , '] as $raw) {
            $k = $this->kernel(['auth' => ['allowed_emails' => $raw]]);
            $this->assertError($this->google($k, $this->token()), 403, 'NOT_ALLOWED');
            $this->assertError($this->dev($k, 'user@example.com', 'x'), 403, 'NOT_ALLOWED');
        }
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('sessions'));
        // 空は誰でも
        $this->assertSame(200, $this->google($this->kernel(['auth' => ['allowed_emails' => '']]), $this->token())->status);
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
        $token = $this->login($k);
        $user = $k->auth()->requireUser($this->req('GET', '/me', null, [self::COOKIE => $token]));
        $this->assertSame('owner@example.com', $user['email']);
    }

    public function testNothingSensitiveIsLogged(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel();
        error_log('canary');
        $bad = $this->token(['aud' => 'other']) . 'x';
        $this->assertSame(401, $this->google($k, $bad)->status);
        $good = $this->token(['email' => 'secret-owner@example.com', 'name' => 'Secret Name']);
        $res = $this->google($k, $good);
        $this->assertSame(200, $res->status);
        $cookie = $this->tokenOf($res);
        $this->keysDown = true;
        $this->assertSame(200, $this->me($k, $cookie)->status);
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('canary', $out);   // 捕まえられていること
        foreach ([$bad, $good, $cookie, 'secret-owner@example.com', 'Secret Name', explode('.', $good)[2]] as $secret) {
            $this->assertStringNotContainsString($secret, $out);
        }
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

    private function userIdOf(Response $res): int
    {
        return (int) $res->body['user']['id'];
    }

    public function testFirstLoginPreparesOnePlace(): void
    {
        $this->assertSame('自宅', \App\Places\Places::FIRST_NAME);
        $k = $this->kernel();
        $res = $this->dev($k, 'new@example.com', '新しい人');
        $this->assertSame(200, $res->status);
        $id = $this->userIdOf($res);
        // GET /places に「自宅」が 1 つ。その場所に、結線図「全体」が 1 枚
        $list = $k->handle($this->req('GET', '/places', null, [self::COOKIE => $this->tokenOf($res)]));
        $this->assertSame(200, $list->status);
        $this->assertSame(['自宅'], array_column($list->body['places'], 'name'));
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($id));
        // 2 度ログインしても、増えない
        $this->assertSame(200, $this->dev($k, 'new@example.com', '新しい人')->status);
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($id));
        // Google のログインの道でも、同じ
        $this->login($k);
        $googleUser = (int) $this->pdo->query("SELECT id FROM users WHERE google_sub = '1234567890'")->fetchColumn();
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($googleUser));
    }

    public function testLoginKeepsExistingPlaces(): void
    {
        $k = $this->kernel();
        $res = $this->dev($k, 'has@example.com', '持っている人');
        $id = $this->userIdOf($res);
        $cookies = [self::COOKIE => $this->tokenOf($res)];
        $this->pdo->prepare('UPDATE places SET name = ? WHERE owner_id = ?')->execute(['実家', $id]);
        $this->assertSame(201, $k->handle($this->req('POST', '/places', json_encode(['name' => '事務所']), $cookies))->status);
        $this->assertSame(200, $this->dev($k, 'has@example.com', '持っている人')->status);
        $this->assertSame([['実家', ['全体']], ['事務所', ['全体']]], $this->placesOf($id));
    }

    public function testLoginPreparesPlaceForUserWithoutPlaces(): void
    {
        // 区切り 8 までに場所を全部消した利用者（行を直接消して作る）
        $k = $this->kernel();
        $id = $this->userIdOf($this->dev($k, 'empty@example.com', '空の人'));
        $this->pdo->prepare('DELETE FROM places WHERE owner_id = ?')->execute([$id]);
        $this->assertSame([], $this->placesOf($id));
        $this->assertSame(200, $this->dev($k, 'empty@example.com', '空の人')->status);
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($id));
    }

    public function testLoginSucceedsWhenPlaceCannotBeMade(): void
    {
        // 起きないはずの失敗をまねる（結線図のテーブルが無いので、場所を作るトランザクションが取り消される）
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel();
        error_log('canary');
        $this->pdo->exec('RENAME TABLE diagrams TO diagrams_away');
        try {
            $res = $this->dev($k, 'unlucky@example.com', '運の悪い人');
        } finally {
            $this->pdo->exec('RENAME TABLE diagrams_away TO diagrams');
        }
        $this->assertSame(200, $res->status);
        $id = $this->userIdOf($res);
        $this->assertNotNull($this->me($k, $this->tokenOf($res))->body['user']);
        $this->assertSame([], $this->placesOf($id));
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('canary', $out);
        $this->assertStringContainsString('最初の場所を作れませんでした', $out);
        foreach (['unlucky@example.com', '運の悪い人'] as $secret) {
            $this->assertStringNotContainsString($secret, $out);
        }
        // 次のログインで、作り直す
        $this->assertSame(200, $this->dev($k, 'unlucky@example.com', '運の悪い人')->status);
        $this->assertSame([['自宅', ['全体']]], $this->placesOf($id));
    }

    public function testNoPlaceForRejectedLogins(): void
    {
        // 停止された利用者、絞り込みで断られた人には、場所を作らない
        $k = $this->kernel(['auth' => ['allowed_emails' => 'only@example.com']]);
        $this->assertError($this->dev($k, 'other@example.com', 'x'), 403, 'NOT_ALLOWED');
        $this->assertSame(0, $this->rows('places'));
    }
}
