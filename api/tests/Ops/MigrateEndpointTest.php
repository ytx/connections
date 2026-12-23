<?php
declare(strict_types=1);

namespace Tests\Ops;

use App\Config;
use App\Http\Request;
use App\Kernel;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

final class MigrateEndpointTest extends TestCase
{
    protected function setUp(): void
    {
        TestDb::dropAll(TestDb::connect());
    }

    protected function tearDown(): void
    {
        foreach ($this->dirs as $dir) {
            PrivateDir::remove($dir);
        }
        TestDb::dropAll(TestDb::connect());
    }

    /** @var list<string> */
    private array $dirs = [];

    private function privateDir(): string
    {
        return $this->dirs[] = PrivateDir::create(true);
    }

    private function kernel(string $token = 'secret-token', ?string $privateDir = null): Kernel
    {
        $config = new Config(['release' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => $token]);
        return new Kernel($config, fn () => TestDb::connect(), $privateDir ?? $this->privateDir());
    }

    private function post(?string $token, string $method = 'POST'): Request
    {
        $headers = ['host' => TestHost::HOST] + ($token === null ? [] : ['x-deploy-token' => $token]);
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

    public function testMissingDirectoryIs500WithoutPath(): void
    {
        $prev = ini_set('error_log', '/dev/null');
        try {
            $res = $this->kernel('secret-token', '/no/such/secret-dir')->handle($this->post('secret-token'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(500, $res->status);
        $this->assertSame('MIGRATION_FAILED', $res->body['error']['code']);
        $this->assertSame('directory', $res->body['error']['message']);
        $this->assertStringNotContainsString('secret-dir', json_encode($res->body));
    }

    public function testRecordFailureIs500NotRecorded(): void
    {
        $dir = $this->dirs[] = PrivateDir::create();
        file_put_contents($dir . '/migrations/0001_rename.sql', 'RENAME TABLE migrations TO t_renamed');
        $prev = ini_set('error_log', '/dev/null');
        try {
            $res = $this->kernel('secret-token', $dir)->handle($this->post('secret-token'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(500, $res->status);
        $this->assertSame('MIGRATION_NOT_RECORDED', $res->body['error']['code']);
        $this->assertSame('0001_rename.sql', $res->body['error']['message']);
    }
}
