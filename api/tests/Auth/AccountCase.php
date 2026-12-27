<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Config;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/** 利用者の API（/me、/account、/account/key、/account/restore）のテストの土台 */
abstract class AccountCase extends TestCase
{
    protected const COOKIE = '__Host-cx_session'; // TestHost::APP_URL は https
    /** テストの既定の相手の IP アドレス（文書用のアドレス） */
    protected const IP = '192.0.2.1';

    protected \PDO $pdo;
    protected FakeClock $clock;
    protected string $dir;
    protected int $pdoCalls = 0;
    private ?string $oldErrorLog = null;
    protected string $logPath = '';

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

    /**
     * @param array<string,mixed> $over 設定の上書き（深いところは置き換え）
     * @param ?\Closure(): \PDO $connect 本体の接続を作る関数（テストで差し替える）。null なら TestDb::connect
     */
    protected function kernel(array $over = [], ?\Closure $connect = null): Kernel
    {
        // PHPUnit は test の前に error_log を差し替えるので、本体の中で向け直す（ログを画面に出さない）
        $prev = ini_set('error_log', $this->logPath);
        $this->oldErrorLog ??= $prev === false ? '' : $prev;
        return new Kernel(
            new Config(array_replace_recursive(TestDb::values(), ['deploy_token' => 'test-deploy-token'], $over)),
            function () use ($connect): \PDO {
                $this->pdoCalls++;
                return $connect === null ? TestDb::connect() : $connect();
            },
            $this->dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $this->clock->closure(),
        );
    }

    /** @param array<string,string> $cookies */
    protected function req(string $method, string $path, array $cookies = [], bool $csrf = true, string $body = '', string $ip = self::IP): Request
    {
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json'];
        if ($csrf) {
            $headers['x-connections-request'] = '1';
        }
        return new Request($method, $path, [], $headers, $body, $cookies, $ip);
    }

    /** @param array<string,string> $cookies */
    protected function start(Kernel $k, array $cookies = [], string $ip = self::IP): Response
    {
        return $k->handle($this->req('POST', '/account', $cookies, true, '', $ip));
    }

    protected function me(Kernel $k, ?string $token, string $name = self::COOKIE): Response
    {
        return $k->handle($this->req('GET', '/me', $token === null ? [] : [$name => $token]));
    }

    /** @return string Set-Cookie の鍵 */
    protected function tokenOf(Response $res, string $name = self::COOKIE): string
    {
        foreach ($res->cookies as $c) {
            if (preg_match('/\A' . preg_quote($name, '/') . '=([^;]*)/', $c, $m) === 1) {
                return $m[1];
            }
        }
        $this->fail('Set-Cookie が無い');
    }

    /** 行の数。users は「はじめる」で作られた行だけ（汎用の定義の持ち主の行は数えない） */
    protected function rows(string $table): int
    {
        $where = $table === 'users' ? ' WHERE system_key IS NULL' : '';
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`" . $where)->fetchColumn();
    }

    protected function assertError(Response $res, int $status, string $code): void
    {
        $this->assertSame($status, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($code, $res->body['error']['code'] ?? null);
    }

    protected function assertClearsCookie(Response $res): void
    {
        $this->assertCount(1, $res->cookies);
        $this->assertStringStartsWith(self::COOKIE . '=;', $res->cookies[0]);
        $this->assertStringContainsString('Max-Age=0', $res->cookies[0]);
        $this->assertStringContainsString('; Secure', $res->cookies[0]);
    }

    protected function idOf(string $publicId): int
    {
        $st = $this->pdo->prepare('SELECT id FROM users WHERE public_id = ?');
        $st->execute([$publicId]);
        return (int) $st->fetchColumn();
    }
}
