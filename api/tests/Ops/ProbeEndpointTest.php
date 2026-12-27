<?php
declare(strict_types=1);

namespace Tests\Ops;

use App\Config;
use App\Http\Request;
use App\Kernel;
use App\Ops\HttpGet;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

final class ProbeEndpointTest extends TestCase
{
    private string $privateDir;

    protected function setUp(): void
    {
        $this->privateDir = PrivateDir::create();
    }

    protected function tearDown(): void
    {
        PrivateDir::remove($this->privateDir);
    }

    private function kernel(?\Closure $httpGet = null, ?\Closure $pdoFactory = null, string $token = 'secret-token'): Kernel
    {
        $config = new Config(['release' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => $token]);
        return new Kernel(
            $config,
            $pdoFactory ?? fn () => TestDb::connect(),
            $this->privateDir,
            $httpGet ?? fn (string $url, int $timeoutSec): int => 200,
        );
    }

    private function probe(?string $token, array $extraHeaders = []): Request
    {
        $headers = $extraHeaders + ['host' => TestHost::HOST] + ($token === null ? [] : ['x-deploy-token' => $token]);
        return new Request('GET', '/_ops/probe', [], $headers, '');
    }

    private function echoRequest(?string $token, string $body): Request
    {
        return new Request('POST', '/_ops/echo', [], ['host' => TestHost::HOST] + ($token === null ? [] : ['x-deploy-token' => $token]), $body);
    }

    public function testProbeRequiresToken(): void
    {
        $this->assertSame(403, $this->kernel()->handle($this->probe(null))->status);
        $this->assertSame(403, $this->kernel()->handle($this->probe('wrong'))->status);
        $this->assertSame(403, $this->kernel(token: '')->handle($this->probe(''))->status);
    }

    public function testProbeReturnsAllKeys(): void
    {
        $called = [];
        $httpGet = function (string $url, int $timeoutSec) use (&$called): int {
            $called = [$url, $timeoutSec];
            return 200;
        };
        $res = $this->kernel($httpGet)->handle($this->probe('secret-token'));
        $this->assertSame(200, $res->status);
        $b = $res->body;
        foreach (['php_version', 'sapi', 'max_execution_time', 'memory_limit', 'upload_max_filesize', 'post_max_size', 'timezone',
            'extensions', 'authorization_header_received', 'outbound_https', 'mysql_version', 'private_var_writable',
            'display_errors', 'display_startup_errors', 'log_errors', 'error_log_set', 'opcache_enabled', 'opcache_revalidate_freq',
            'server_timezone', 'config_mode', 'config_owner_matches', 'transaction_isolation', 'serialize_precision'] as $key) {
            $this->assertArrayHasKey($key, $b);
        }
        $this->assertSame(PHP_VERSION, $b['php_version']);
        $this->assertSame(php_sapi_name(), $b['sapi']);
        $this->assertSame('Asia/Tokyo', $b['timezone']);
        $this->assertSame(['curl', 'openssl', 'pdo_mysql', 'mbstring', 'sodium', 'json'], array_keys($b['extensions']));
        foreach ($b['extensions'] as $loaded) {
            $this->assertIsBool($loaded);
        }
        $this->assertTrue($b['extensions']['json']);
        $this->assertSame(['ok' => true, 'status' => 200], $b['outbound_https']);
        $this->assertSame(['https://api.anthropic.com/', 5], $called);
        $this->assertIsString($b['mysql_version']);
        $this->assertNotSame('', $b['mysql_version']);
        $this->assertTrue($b['private_var_writable']);
        $this->assertContains($b['transaction_isolation'], ['READ-UNCOMMITTED', 'READ-COMMITTED', 'REPEATABLE-READ', 'SERIALIZABLE']);
        $this->assertSame((string) ini_get('serialize_precision'), $b['serialize_precision']);
        $this->assertSame([], array_values(array_diff(scandir($this->privateDir . '/var') ?: [], ['.', '..'])), '一時ファイルが残っている');
    }

    public function testProbeReportsOutboundFailure(): void
    {
        $httpGet = fn (string $url, int $timeoutSec): int => throw new \RuntimeException('connection refused');
        $res = $this->kernel($httpGet)->handle($this->probe('secret-token'));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => false, 'error' => 'connection refused'], $res->body['outbound_https']);
    }

    public function testProbeReportsAnyHttpStatusAsReached(): void
    {
        // キーを送らないので、入口は 2xx とは限らない。応答が返れば、つながっている
        foreach ([401, 403, 404] as $status) {
            $res = $this->kernel(fn (string $u, int $t): int => $status)->handle($this->probe('secret-token'));
            $this->assertSame(['ok' => true, 'status' => $status], $res->body['outbound_https']);
        }
        // 状態コードとして読めない値は、つながっていない
        $res = $this->kernel(fn (string $u, int $t): int => 0)->handle($this->probe('secret-token'));
        $this->assertSame(['ok' => false, 'error' => 'HTTP 0'], $res->body['outbound_https']);
    }

    public function testProbeDetectsAuthorizationHeader(): void
    {
        $with = $this->kernel()->handle($this->probe('secret-token', ['authorization' => 'Bearer header-secret-1']));
        $this->assertTrue($with->body['authorization_header_received']);
        $this->assertStringNotContainsString('header-secret-1', json_encode($with->body));
        $without = $this->kernel()->handle($this->probe('secret-token'));
        $this->assertFalse($without->body['authorization_header_received']);
    }

    public function testProbeMysqlVersionIsNullWhenDbDown(): void
    {
        $prev = ini_set('error_log', '/dev/null');
        try {
            $res = $this->kernel(null, fn () => throw new \PDOException('db-down-secret'))->handle($this->probe('secret-token'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(200, $res->status);
        $this->assertNull($res->body['mysql_version']);
        $this->assertNull($res->body['transaction_isolation']);
        $this->assertStringNotContainsString('db-down-secret', json_encode($res->body));
    }

    public function testProbeReportsVarNotWritable(): void
    {
        PrivateDir::remove($this->privateDir . '/var');
        $res = $this->kernel()->handle($this->probe('secret-token'));
        $this->assertSame(200, $res->status);
        $this->assertFalse($res->body['private_var_writable']);
    }

    public function testProbeLeaksNoConfigOrPaths(): void
    {
        $config = new Config(['release' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => 'secret-token', 'db' => ['host' => 'db-host-x', 'password' => 'db-pass-x']]);
        $kernel = new Kernel($config, fn () => TestDb::connect(), $this->privateDir, fn (string $u, int $t): int => 200);
        // スラッシュをエスケープしない形にして、パスの文字列がそのまま検索に掛かるようにする
        $json = json_encode($kernel->handle($this->probe('secret-token'))->body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $this->assertStringContainsString('"mysql_version"', $json);
        foreach (['secret-token', 'db-host-x', 'db-pass-x', $this->privateDir, sys_get_temp_dir(), dirname(__DIR__, 2), '/tmp/', '/var/www'] as $needle) {
            $this->assertStringNotContainsString($needle, $json);
        }
        // 検索の仕組みが効いていること（パスが入っていれば見つかる）
        $this->assertStringContainsString($this->privateDir, json_encode(['p' => $this->privateDir], JSON_UNESCAPED_SLASHES));
    }

    public function testProbeReportsErrorHandlingAndHostFields(): void
    {
        $prevLog = ini_set('log_errors', '1');
        $prevErr = ini_set('error_log', '/dev/null');
        $prevDisp = ini_set('display_errors', '0');
        $prevStart = ini_set('display_startup_errors', '0');
        try {
            $b = $this->kernel()->handle($this->probe('secret-token'))->body;
        } finally {
            ini_set('log_errors', (string) $prevLog);
            ini_set('error_log', (string) $prevErr);
            ini_set('display_errors', (string) $prevDisp);
            ini_set('display_startup_errors', (string) $prevStart);
        }
        $this->assertSame('0', $b['display_errors']);
        $this->assertSame('0', $b['display_startup_errors']);
        $this->assertTrue($b['log_errors']);
        $this->assertTrue($b['error_log_set']);
        
        $this->assertIsBool($b['opcache_enabled']);
        $this->assertTrue($b['opcache_revalidate_freq'] === null || is_int($b['opcache_revalidate_freq']));
        $this->assertSame('Asia/Tokyo', $b['timezone']);
        $this->assertSame(['default', 'ini'], array_keys($b['server_timezone']));
        $this->assertNull($b['config_mode'], 'config.php が無いときは null');
        $this->assertNull($b['config_owner_matches']);
    }

    public function testProbeReportsSerializePrecisionAsSet(): void
    {
        $prev = ini_set('serialize_precision', '17');
        try {
            $b = $this->kernel()->handle($this->probe('secret-token'))->body;
        } finally {
            ini_set('serialize_precision', $prev === false ? '-1' : $prev);
        }
        $this->assertSame('17', $b['serialize_precision']);
    }

    public function testProbeReportsServerTimezonePassedIn(): void
    {
        $kernel = new Kernel(
            new Config(['release' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => 'secret-token']),
            fn () => TestDb::connect(),
            $this->privateDir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
        );
        $this->assertSame(['default' => 'UTC', 'ini' => ''], $kernel->handle($this->probe('secret-token'))->body['server_timezone']);
    }

    public function testProbeReportsConfigModeAndOwner(): void
    {
        $file = $this->privateDir . '/config.php';
        file_put_contents($file, '<?php return [];');
        chmod($file, 0600);
        $b = $this->kernel()->handle($this->probe('secret-token'))->body;
        $this->assertSame('600', $b['config_mode']);
        $this->assertTrue($b['config_owner_matches']);
        chmod($file, 0644);
        $this->assertSame('644', $this->kernel()->handle($this->probe('secret-token'))->body['config_mode']);
    }

    public function testProbePostIs405(): void
    {
        $res = $this->kernel()->handle(new Request('POST', '/_ops/probe', [], ['host' => TestHost::HOST, 'x-deploy-token' => 'secret-token'], ''));
        $this->assertSame(405, $res->status);
    }

    public function testEchoReturnsLengthAndHash(): void
    {
        $body = '{"a":"<script>"}';
        $res = $this->kernel()->handle($this->echoRequest('secret-token', $body));
        $this->assertSame(200, $res->status);
        $this->assertSame(['received_bytes' => 16, 'sha256' => hash('sha256', $body)], $res->body);
    }

    public function testEchoDoesNotInterpretBody(): void
    {
        $body = "not json \xff\x00 <?php";
        $res = $this->kernel()->handle($this->echoRequest('secret-token', $body));
        $this->assertSame(200, $res->status);
        $this->assertSame(strlen($body), $res->body['received_bytes']);
        $this->assertSame(hash('sha256', $body), $res->body['sha256']);
    }

    public function testEchoRequiresToken(): void
    {
        $this->assertSame(403, $this->kernel()->handle($this->echoRequest(null, 'x'))->status);
        $this->assertSame(403, $this->kernel()->handle($this->echoRequest('wrong', 'x'))->status);
        $this->assertSame(403, $this->kernel(token: '')->handle($this->echoRequest('', 'x'))->status);
    }

    public function testHttpGetFailsOnUnreachableHost(): void
    {
        $get = HttpGet::create();
        $this->expectException(\Throwable::class);
        $get('https://unreachable.invalid/', 2);
    }
}
