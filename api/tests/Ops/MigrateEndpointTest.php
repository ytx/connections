<?php
declare(strict_types=1);

namespace Tests\Ops;

use App\Config;
use App\Http\Request;
use App\Kernel;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

final class MigrateEndpointTest extends TestCase
{
    protected function setUp(): void
    {
        TestDb::dropAll(TestDb::connect());
    }

    protected function tearDown(): void
    {
        TestDb::dropAll(TestDb::connect());
    }

    private function kernel(string $token = 'secret-token'): Kernel
    {
        $config = new Config(['release' => 'test', 'deploy_token' => $token]);
        return new Kernel($config, fn () => TestDb::connect(), __DIR__ . '/../../migrations');
    }

    private function post(?string $token, string $method = 'POST'): Request
    {
        $headers = $token === null ? [] : ['x-deploy-token' => $token];
        return new Request($method, '/_ops/migrate', [], $headers, '');
    }

    public function testRejectsMissingToken(): void
    {
        $res = $this->kernel()->handle($this->post(null));
        $this->assertSame(403, $res->status);
        $this->assertSame('FORBIDDEN', $res->body['error']['code']);
    }

    public function testRejectsWrongToken(): void
    {
        $res = $this->kernel()->handle($this->post('wrong'));
        $this->assertSame(403, $res->status);
        $this->assertSame('FORBIDDEN', $res->body['error']['code']);
    }

    public function testRejectsWhenConfiguredTokenIsEmpty(): void
    {
        $res = $this->kernel('')->handle($this->post(''));
        $this->assertSame(403, $res->status);
    }

    public function testAppliesWithToken(): void
    {
        $res = $this->kernel()->handle($this->post('secret-token'));
        $this->assertSame(200, $res->status);
        $this->assertContains('0001_create_app_meta.sql', $res->body['applied']);
        $this->assertGreaterThanOrEqual(1, $res->body['version']);
    }

    public function testGetIs405(): void
    {
        $res = $this->kernel()->handle($this->post('secret-token', 'GET'));
        $this->assertSame(405, $res->status);
    }
}
