<?php
declare(strict_types=1);

namespace Tests\Ops;

use App\Config;
use App\Definitions\GenericCatalog;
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

    private function kernel(string $token = 'secret-token', ?string $privateDir = null, ?\Closure $genericEntries = null): Kernel
    {
        $config = new Config(['release' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => $token]);
        return new Kernel($config, fn () => TestDb::connect(), $privateDir ?? $this->privateDir(), genericEntries: $genericEntries);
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

    public function testSyncsGenericDefinitionsEveryTime(): void
    {
        $dir = $this->privateDir();
        $count = count(GenericCatalog::entries());
        $first = $this->kernel('secret-token', $dir)->handle($this->post('secret-token'));
        $this->assertSame(200, $first->status, json_encode($first->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['applied', 'version', 'generic'], array_keys($first->body));
        $this->assertContains('0018_add_generic_key_to_definitions.sql', $first->body['applied']);
        $this->assertContains('0019_seed_app_user.sql', $first->body['applied']);
        $this->assertSame(['created' => $count, 'updated' => 0, 'hidden' => 0], $first->body['generic']);

        $second = $this->kernel('secret-token', $dir)->handle($this->post('secret-token'));
        $this->assertSame(200, $second->status);
        $this->assertSame([], $second->body['applied']);
        $this->assertSame(['created' => 0, 'updated' => 0, 'hidden' => 0], $second->body['generic']);
        $pdo = TestDb::connect();
        $this->assertSame($count, (int) $pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn());
    }

    public function testGenericSyncFailureIs500(): void
    {
        $dir = $this->privateDir();
        $logDir = $this->dirs[] = PrivateDir::create();
        $other = TestDb::connect();
        $lockFree = null;
        $prev = ini_set('error_log', $logDir . '/php.log');
        try {
            $kernel = $this->kernel('secret-token', $dir, function () use ($other, &$lockFree): array {
                $lockFree = (int) $other->query("SELECT IS_FREE_LOCK('connections_migrate')")->fetchColumn();
                throw new \UnexpectedValueException('一覧が読めません');
            });
            $res = $kernel->handle($this->post('secret-token'));
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        // 合わせる処理は、テーブルの変更と同じロックの中で走り、失敗しても、ロックは放される
        $this->assertSame(0, $lockFree);
        $this->assertSame(1, (int) $other->query("SELECT IS_FREE_LOCK('connections_migrate')")->fetchColumn());
        unset($kernel);
        $this->assertSame(500, $res->status);
        $this->assertSame('GENERIC_SYNC_FAILED', $res->body['error']['code']);
        $this->assertStringContainsString('UnexpectedValueException', (string) file_get_contents($logDir . '/php.log'));
        // テーブルの変更は済んでいる。直してから流し直せば、合わせられる
        $again = $this->kernel('secret-token', $dir)->handle($this->post('secret-token'));
        $this->assertSame(200, $again->status);
        $this->assertSame([], $again->body['applied']);
        $this->assertSame(count(GenericCatalog::entries()), $again->body['generic']['created']);
    }
}
