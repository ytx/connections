<?php
declare(strict_types=1);

namespace Tests\Http;

use App\Http\Guard;
use App\Http\HttpError;
use App\Http\Request;
use PHPUnit\Framework\TestCase;

final class GuardTest extends TestCase
{
    private const APP_URL = 'https://connections.example.com';

    /** @param array<string,string> $headers */
    private function req(string $method, string $path, array $headers = [], ?string $host = 'connections.example.com'): Request
    {
        if ($host !== null) {
            $headers['host'] = $host;
        }
        return new Request($method, $path, [], $headers, '');
    }

    private function assertPasses(Request $r, string $appUrl = self::APP_URL): void
    {
        Guard::check($r, $appUrl);
        $this->addToAssertionCount(1);
    }

    private function assertRejected(Request $r, int $status, ?string $code = null, string $appUrl = self::APP_URL): void
    {
        try {
            Guard::check($r, $appUrl);
            $this->fail('HttpError が出るはず');
        } catch (HttpError $e) {
            $this->assertSame($status, $e->status);
            if ($code !== null) {
                $this->assertSame($code, $e->errorCode);
            }
        }
    }

    private const W = ['x-connections-request' => '1'];

    public function testSameHostPasses(): void
    {
        $this->assertPasses($this->req('GET', '/health'));
    }

    public function testHostWithPortPasses(): void
    {
        $this->assertPasses($this->req('GET', '/health', [], 'connections.example.com:443'));
    }

    public function testHostIsCaseInsensitive(): void
    {
        $this->assertPasses($this->req('GET', '/health', [], 'Connections.Example.COM'));
    }

    public function testOtherHostIs421(): void
    {
        $this->assertRejected($this->req('GET', '/health', [], 'other.example.net'), 421, 'WRONG_HOST');
    }

    public function testMissingHostIs421(): void
    {
        $this->assertRejected($this->req('GET', '/health', [], null), 421, 'WRONG_HOST');
    }

    public function testSuffixHostIs421(): void
    {
        $this->assertRejected($this->req('GET', '/health', [], 'connections.example.com.evil.example'), 421);
    }

    public function testPrefixAndUserinfoHostsAre421(): void
    {
        foreach (['evilconnections.example.com', 'connections.example.com@evil.example', 'evil.example@connections.example.com', 'connections.example.com/x', 'connections.example.com:80:90', ''] as $h) {
            $this->assertRejected($this->req('GET', '/health', [], $h), 421);
        }
    }

    public function testPostWithoutHeaderIs403(): void
    {
        $this->assertRejected($this->req('POST', '/auth/logout'), 403, 'CSRF');
    }

    public function testPostWithHeaderPasses(): void
    {
        $this->assertPasses($this->req('POST', '/auth/logout', self::W));
    }

    public function testPostWithWrongHeaderValueIs403(): void
    {
        $this->assertRejected($this->req('POST', '/auth/logout', ['x-connections-request' => '0']), 403);
    }

    public function testPostWithOtherOriginIs403(): void
    {
        $this->assertRejected($this->req('POST', '/auth/logout', self::W + ['origin' => 'https://evil.example']), 403, 'CSRF');
    }

    public function testPostWithSameOriginPasses(): void
    {
        $this->assertPasses($this->req('POST', '/auth/logout', self::W + ['origin' => 'https://connections.example.com']));
    }

    public function testPostWithNullOriginIs403(): void
    {
        $this->assertRejected($this->req('POST', '/auth/logout', self::W + ['origin' => 'null']), 403);
    }

    public function testUnparseableOriginsAre403(): void
    {
        foreach (['', 'not a url', 'https://', 'https://connections.example.com@evil.example', 'https://evil.example/connections.example.com', 'https://connections.example.com.evil.example'] as $o) {
            $this->assertRejected($this->req('POST', '/auth/logout', self::W + ['origin' => $o]), 403);
        }
    }

    public function testGetIgnoresWriteRules(): void
    {
        $this->assertPasses($this->req('GET', '/me', ['origin' => 'https://evil.example']));
    }

    public function testDeleteNeedsHeader(): void
    {
        $this->assertRejected($this->req('DELETE', '/me'), 403);
    }

    public function testPutAndPatchNeedHeader(): void
    {
        $this->assertRejected($this->req('PUT', '/x'), 403);
        $this->assertRejected($this->req('PATCH', '/x'), 403);
    }

    public function testUnknownMethodNeedsHeader(): void
    {
        foreach (['PROPFIND', 'QUERY', 'FOO'] as $m) {
            $this->assertRejected($this->req($m, '/x'), 403, 'CSRF');
        }
    }

    public function testUnknownMethodWithHeaderPasses(): void
    {
        $this->assertPasses($this->req('QUERY', '/x', self::W));
    }

    public function testHeadAndOptionsPassWithoutHeader(): void
    {
        $this->assertPasses($this->req('HEAD', '/x'));
        $this->assertPasses($this->req('OPTIONS', '/x'));
    }

    public function testOpsPathSkipsWriteCheck(): void
    {
        $this->assertPasses($this->req('POST', '/_ops/migrate'));
    }

    public function testOpsPathStillChecksHost(): void
    {
        $this->assertRejected($this->req('POST', '/_ops/migrate', [], 'other.example.net'), 421);
    }

    public function testLocalhostAnyPort(): void
    {
        $this->assertPasses($this->req('GET', '/health', [], 'localhost:22408'), 'http://localhost:23408');
    }
}
