<?php
declare(strict_types=1);

namespace Tests;

use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Kernel;
use PHPUnit\Framework\TestCase;

final class KernelTest extends TestCase
{
    private function kernel(\Closure $pdoFactory): Kernel
    {
        return new Kernel(new Config(['release' => 'test', 'app_url' => TestHost::APP_URL]), $pdoFactory, sys_get_temp_dir() . '/no-private');
    }

    private function get(string $path): Request
    {
        return new Request('GET', $path, [], ['host' => TestHost::HOST], '');
    }

    public function testHealthOk(): void
    {
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($this->get('/health'));
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true, 'db' => true, 'release' => 'test'], $res->body);
    }

    public function testHealthDbDown(): void
    {
        $prev = ini_set('error_log', '/dev/null');
        try {
            $res = $this->kernel(fn () => throw new \PDOException('down-secret'))->handle($this->get('/health'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertStringNotContainsString('down-secret', json_encode($res->body));
        $this->assertSame(503, $res->status);
        $this->assertSame(['ok' => false, 'db' => false, 'release' => 'test'], $res->body);
    }

    public function testUnknownRouteIsJson404(): void
    {
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($this->get('/nope'));
        $this->assertSame(404, $res->status);
        $this->assertSame('NOT_FOUND', $res->body['error']['code']);
    }

    public function testUnhandledExceptionIs500WithoutDetails(): void
    {
        $prev = ini_set('error_log', '/dev/null');
        try {
            $res = $this->kernel(fn () => throw new \RuntimeException('secret'))->handle($this->get('/health'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(500, $res->status);
        $this->assertSame('INTERNAL', $res->body['error']['code']);
        $this->assertStringNotContainsString('secret', json_encode($res->body));
    }

    public function testUnhandledExceptionLogHasNoArguments(): void
    {
        $log = tempnam(sys_get_temp_dir(), 'errlog');
        $prev = ini_set('error_log', $log);
        try {
            $res = $this->kernel(function (): \PDO {
                $connect = static function (string $password): void {
                    throw new \RuntimeException('接続できません');
                };
                $connect('arg-secret-9f3k');
            })->handle($this->get('/health'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $out = (string) file_get_contents($log);
        unlink($log);
        $this->assertSame(500, $res->status);
        $this->assertStringContainsString('RuntimeException', $out);
        $this->assertStringContainsString('接続できません', $out);
        $this->assertStringContainsString('KernelTest.php', $out);
        $this->assertStringNotContainsString('arg-secret-9f3k', $out);
    }

    public function testUnhandledExceptionLogIncludesPrevious(): void
    {
        $log = tempnam(sys_get_temp_dir(), 'errlog');
        $prev = ini_set('error_log', $log);
        try {
            $this->kernel(fn () => throw new \RuntimeException('外側', 0, new \PDOException('SQLSTATE[HY000] 内側')))
                ->handle($this->get('/health'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $out = (string) file_get_contents($log);
        unlink($log);
        $this->assertStringContainsString('外側', $out);
        $this->assertStringContainsString('previous: PDOException: SQLSTATE[HY000] 内側', $out);
        $this->assertSame(1, substr_count(rtrim($out), "\n") + 1, 'ログは 1 行');
    }

    public function testBodyShorterThanContentLengthIs413(): void
    {
        $req = new Request('POST', '/_ops/echo', [], ['host' => TestHost::HOST, 'content-length' => '2000000', 'x-deploy-token' => 'x'], '');
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($req);
        $this->assertSame(413, $res->status);
        $this->assertSame('PAYLOAD_TOO_LARGE', $res->body['error']['code']);
    }

    public function testOtherHostIs421(): void
    {
        $req = new Request('GET', '/health', [], ['host' => 'other.example.net'], '');
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($req);
        $this->assertSame(421, $res->status);
        $this->assertSame('WRONG_HOST', $res->body['error']['code']);
    }

    public function testMultipartIsNotRejectedAs413(): void
    {
        $headers = [
            'host' => TestHost::HOST,
            'x-connections-request' => '1',
            'content-type' => 'multipart/form-data; boundary=x',
            'content-length' => '100',
        ];
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle(new Request('POST', '/nope', [], $headers, ''));
        $this->assertSame(404, $res->status);
    }

    public function testMatchingContentLengthIsNotRejected(): void
    {
        $req = new Request('GET', '/health', [], ['host' => TestHost::HOST, 'content-length' => '3'], 'abc');
        $this->assertSame(200, $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($req)->status);
        $req = new Request('GET', '/health', [], ['host' => TestHost::HOST, 'content-length' => '0'], '');
        $this->assertSame(200, $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($req)->status);
    }

    public function testWrongHostWinsOverPayloadTooLarge(): void
    {
        $r = new Request('POST', '/health', [], ['host' => 'other.example.net', 'content-length' => '100'], '');
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($r);
        $this->assertSame(421, $res->status);
    }

    public function testCsrfWinsOverPayloadTooLarge(): void
    {
        $r = new Request('POST', '/health', [], ['host' => TestHost::HOST, 'content-length' => '100'], '');
        $res = $this->kernel(fn () => new \PDO('sqlite::memory:'))->handle($r);
        $this->assertSame(403, $res->status);
        $this->assertSame('CSRF', $res->body['error']['code']);
    }

    public function testValidationErrorCarriesFields(): void
    {
        $res = Kernel::errorResponse(new HttpError(422, 'VALIDATION', '入力を確かめてください', ['name' => '名前を入れてください']));
        $this->assertSame(422, $res->status);
        $this->assertSame('VALIDATION', $res->body['error']['code']);
        $this->assertSame('名前を入れてください', $res->body['error']['fields']['name']);
    }

    public function testErrorWithoutFieldsHasNoFieldsKey(): void
    {
        $res = Kernel::errorResponse(new HttpError(404, 'NOT_FOUND', 'ない'));
        $this->assertSame(['error' => ['code' => 'NOT_FOUND', 'message' => 'ない']], $res->body);
    }
}
