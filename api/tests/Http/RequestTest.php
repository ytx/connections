<?php
declare(strict_types=1);

namespace Tests\Http;

use App\Http\HttpError;
use App\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class RequestTest extends TestCase
{
    public static function paths(): array
    {
        return [
            ['/api/health', '/health'],
            ['/api/health/', '/health'],
            ['/api/health?x=1', '/health'],
            ['/connections.example.com/api/health', '/health'],
            ['/api', '/'],
            ['/api/', '/'],
            ['/api/items/12', '/items/12'],
            ['/api/a%20b', '/a b'],
            ['/api/items/api', '/items/api'],
            ['/api/items/api/', '/items/api'],
            ['/apix', '/apix'],
            ['/health', '/health'],
        ];
    }

    #[DataProvider('paths')]
    public function testPathFromUri(string $uri, string $expected): void
    {
        $this->assertSame($expected, Request::pathFromUri($uri));
    }

    public function testHeadersFromServerWithHttpPrefix(): void
    {
        $h = Request::headersFromServer(['HTTP_CONTENT_TYPE' => 'application/json', 'HTTP_CONTENT_LENGTH' => '12', 'HTTP_X_DEPLOY_TOKEN' => 't']);
        $r = new Request('POST', '/', [], $h, '');
        $this->assertSame('application/json', $r->header('Content-Type'));
        $this->assertSame('12', $r->header('Content-Length'));
        $this->assertSame('t', $r->header('X-Deploy-Token'));
    }

    public function testHeadersFromServerWithoutHttpPrefixAsInCgi(): void
    {
        $h = Request::headersFromServer(['CONTENT_TYPE' => 'application/json', 'CONTENT_LENGTH' => '12', 'REQUEST_METHOD' => 'POST', 'SERVER_PORT' => 80]);
        $r = new Request('POST', '/', [], $h, '');
        $this->assertSame('application/json', $r->header('Content-Type'));
        $this->assertSame('12', $r->header('Content-Length'));
        $this->assertNull($r->header('Request-Method'));
        $this->assertNull($r->header('Server-Port'));
    }

    public function testRemoteAddr(): void
    {
        $this->assertSame('', (new Request('GET', '/', [], [], ''))->remoteAddr());
        $this->assertSame('192.0.2.1', (new Request('GET', '/', [], [], '', [], '192.0.2.1'))->remoteAddr());
    }

    public function testRemoteAddrFromGlobals(): void
    {
        $saved = $_SERVER;
        try {
            $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/api/me', 'REMOTE_ADDR' => '2001:db8::1'];
            $this->assertSame('2001:db8::1', Request::fromGlobals()->remoteAddr());
            $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/api/me'];
            $this->assertSame('', Request::fromGlobals()->remoteAddr());
            // X-Forwarded-For は見ない（送る側が好きに書ける）
            $_SERVER = ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/api/me', 'HTTP_X_FORWARDED_FOR' => '198.51.100.7'];
            $this->assertSame('', Request::fromGlobals()->remoteAddr());
        } finally {
            $_SERVER = $saved;
        }
    }

    public function testHeaderIsCaseInsensitive(): void
    {
        $r = new Request('GET', '/', [], ['x-deploy-token' => 't'], '');
        $this->assertSame('t', $r->header('X-Deploy-Token'));
        $this->assertNull($r->header('X-Other'));
    }

    public function testJsonParsesObject(): void
    {
        $this->assertSame(['a' => 1], (new Request('POST', '/', [], [], '{"a":1}'))->json());
    }

    public function testJsonThrows400OnBrokenBody(): void
    {
        $this->assertInvalidJson('{"a":');
    }

    public function testJsonThrows400OnNonObject(): void
    {
        $this->assertInvalidJson('"str"');
        $this->assertInvalidJson('');
    }

    private function assertInvalidJson(string $body): void
    {
        try {
            (new Request('POST', '/', [], [], $body))->json();
            $this->fail('HttpError が出るはず');
        } catch (HttpError $e) {
            $this->assertSame(400, $e->status);
            $this->assertSame('INVALID_JSON', $e->errorCode);
        }
    }

    public function testCookie(): void
    {
        $r = new Request('GET', '/', [], [], '', ['a' => 'v1']);
        $this->assertSame('v1', $r->cookie('a'));
        $this->assertNull($r->cookie('b'));
        $this->assertNull((new Request('GET', '/', [], [], ''))->cookie('a'));
    }
}
