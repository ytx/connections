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
        $config = new Config(['release' => 'test', 'deploy_token' => $token]);
        return new Kernel(
            $config,
            $pdoFactory ?? fn () => TestDb::connect(),
            $this->privateDir,
            $httpGet ?? fn (string $url, int $timeoutSec): int => 200,
        );
    }

    private function probe(?string $token, array $extraHeaders = []): Request
    {
        $headers = $extraHeaders + ($token === null ? [] : ['x-deploy-token' => $token]);
        return new Request('GET', '/_ops/probe', [], $headers, '');
    }

    private function echoRequest(?string $token, string $body): Request
    {
        return new Request('POST', '/_ops/echo', [], $token === null ? [] : ['x-deploy-token' => $token], $body);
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
            'extensions', 'authorization_header_received', 'outbound_https', 'mysql_version', 'private_var_writable'] as $key) {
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
        $this->assertSame(['https://www.googleapis.com/oauth2/v3/certs', 5], $called);
        $this->assertIsString($b['mysql_version']);
        $this->assertNotSame('', $b['mysql_version']);
        $this->assertTrue($b['private_var_writable']);
        $this->assertSame([], array_values(array_diff(scandir($this->privateDir . '/var') ?: [], ['.', '..'])), '一時ファイルが残っている');
    }

    public function testProbeReportsOutboundFailure(): void
    {
        $httpGet = fn (string $url, int $timeoutSec): int => throw new \RuntimeException('connection refused');
        $res = $this->kernel($httpGet)->handle($this->probe('secret-token'));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => false, 'error' => 'connection refused'], $res->body['outbound_https']);
    }

    public function testProbeReportsNon2xxAsFailure(): void
    {
        $res = $this->kernel(fn (string $u, int $t): int => 403)->handle($this->probe('secret-token'));
        $this->assertFalse($res->body['outbound_https']['ok']);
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
        $config = new Config(['release' => 'test', 'deploy_token' => 'secret-token', 'db' => ['host' => 'db-host-x', 'password' => 'db-pass-x']]);
        $kernel = new Kernel($config, fn () => TestDb::connect(), $this->privateDir, fn (string $u, int $t): int => 200);
        $json = json_encode($kernel->handle($this->probe('secret-token'))->body);
        foreach (['secret-token', 'db-host-x', 'db-pass-x', $this->privateDir, sys_get_temp_dir()] as $needle) {
            $this->assertStringNotContainsString($needle, $json);
        }
    }

    public function testProbePostIs405(): void
    {
        $res = $this->kernel()->handle(new Request('POST', '/_ops/probe', [], ['x-deploy-token' => 'secret-token'], ''));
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
