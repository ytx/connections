<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\GoogleKeys;
use App\Auth\KeysUnavailable;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;

final class GoogleKeysTest extends TestCase
{
    private string $dir;
    private string $cache;
    private FakeClock $clock;
    private int $calls;
    private ?string $oldErrorLog = null;
    /** @var array{status:int, body:string, max_age:?int}|\Throwable */
    private $response;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/gkeys-test-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
        $this->cache = $this->dir . '/keys.json';
        $this->clock = new FakeClock();
        $this->calls = 0;
        $this->response = $this->ok(100);
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
    }

    /** @return array{status:int, body:string, max_age:?int} */
    private function ok(?int $maxAge, string $kid = 'k1'): array
    {
        return ['status' => 200, 'body' => json_encode(['keys' => [['kid' => $kid, 'kty' => 'RSA']]]), 'max_age' => $maxAge];
    }

    private function keys(): GoogleKeys
    {
        // PHPUnit は test の前に error_log を差し替えるので、本体の中で向け直す（ログを画面に出さない）
        $this->oldErrorLog ??= (string) ini_set('error_log', $this->dir . '/php.log');
        $fetch = function (string $url, int $timeout): array {
            $this->calls++;
            $this->assertSame(GoogleKeys::URL, $url);
            if ($this->response instanceof \Throwable) {
                throw $this->response;
            }
            return $this->response;
        };
        return new GoogleKeys($fetch, $this->cache, $this->clock->closure());
    }

    public function testFetchesOnceThenUsesCache(): void
    {
        $keys = $this->keys();
        $first = $keys->get();
        $second = $keys->get();
        $this->assertSame(1, $this->calls);
        $this->assertSame('k1', $first['keys'][0]['kid']);
        $this->assertSame($first, $second);
        // 別のインスタンスでも、ファイルのキャッシュを使う
        $this->keys()->get();
        $this->assertSame(1, $this->calls);
    }

    public function testRefetchesAfterMaxAge(): void
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(99);
        $keys->get();
        $this->assertSame(1, $this->calls);
        $this->clock->advance(2);
        $keys->get();
        $this->assertSame(2, $this->calls);
    }

    public function testMissingMaxAgeDefaultsToOneHour(): void
    {
        $this->response = $this->ok(null);
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(3599);
        $keys->get();
        $this->assertSame(1, $this->calls);
        $this->clock->advance(2);
        $keys->get();
        $this->assertSame(2, $this->calls);
    }

    public function testZeroMaxAgeDefaultsToOneHour(): void
    {
        $this->response = $this->ok(0);
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(3599);
        $keys->get();
        $this->assertSame(1, $this->calls);
    }

    public function testMaxAgeIsCappedAtOneDay(): void
    {
        $this->response = $this->ok(10_000_000);
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(86399);
        $keys->get();
        $this->assertSame(1, $this->calls);
        $this->clock->advance(2);
        $keys->get();
        $this->assertSame(2, $this->calls);
    }

    public function testFetchFailureFallsBackToStaleCache(): void
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(1000);
        $this->response = new \RuntimeException('down');
        $got = $keys->get();
        $this->assertSame(2, $this->calls);
        $this->assertSame('k1', $got['keys'][0]['kid']);
    }

    public function testFetchFailureWithoutCacheThrows(): void
    {
        $this->response = new \RuntimeException('down');
        $this->expectException(KeysUnavailable::class);
        $this->keys()->get();
    }

    public function testNon200IsFailure(): void
    {
        $this->response = ['status' => 500, 'body' => json_encode(['keys' => [['kid' => 'x']]]), 'max_age' => 100];
        $this->expectException(KeysUnavailable::class);
        $this->keys()->get();
    }

    public function testNon200KeepsStaleCache(): void
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(1000);
        $this->response = ['status' => 503, 'body' => json_encode(['keys' => [['kid' => 'new']]]), 'max_age' => 100];
        $this->assertSame('k1', $keys->get()['keys'][0]['kid']);
    }

    public function testInvalidJsonIsFailure(): void
    {
        $this->response = ['status' => 200, 'body' => 'not json', 'max_age' => 100];
        $this->expectException(KeysUnavailable::class);
        $this->keys()->get();
    }

    public function testEmptyKeysIsFailure(): void
    {
        $this->response = ['status' => 200, 'body' => '{"keys":[]}', 'max_age' => 100];
        $this->expectException(KeysUnavailable::class);
        $this->keys()->get();
    }

    public function testRefreshWithin60SecondsDoesNotFetch(): void
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(59);
        $this->response = $this->ok(100, 'k2');
        $got = $keys->refresh();
        $this->assertSame(1, $this->calls);
        $this->assertSame('k1', $got['keys'][0]['kid']);
    }

    public function testRefreshAfter60SecondsFetches(): void
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(60);
        $this->response = $this->ok(100, 'k2');
        $got = $keys->refresh();
        $this->assertSame(2, $this->calls);
        $this->assertSame('k2', $got['keys'][0]['kid']);
        $this->assertSame('k2', $keys->get()['keys'][0]['kid']);
    }

    public function testCacheFileIsMode600(): void
    {
        $this->keys()->get();
        $this->assertFileExists($this->cache);
        $this->assertSame('0600', substr(sprintf('%o', fileperms($this->cache)), -4));
        $this->assertSame(['keys.json'], array_values(array_diff(scandir($this->dir), ['.', '..', 'php.log'])));
    }

    public function testCorruptCacheFileIsIgnored(): void
    {
        file_put_contents($this->cache, 'not json');
        $got = $this->keys()->get();
        $this->assertSame(1, $this->calls);
        $this->assertSame('k1', $got['keys'][0]['kid']);
    }

    public function testCorruptCacheShapeIsIgnored(): void
    {
        file_put_contents($this->cache, json_encode(['fetched_at' => 'x', 'expires_at' => 9999999999, 'jwks' => 'str']));
        $this->keys()->get();
        $this->assertSame(1, $this->calls);
    }

    public function testUnwritableCacheStillReturnsKeys(): void
    {
        $this->cache = $this->dir . '/missing-dir/keys.json';
        $log = $this->dir . '/php.log';
        $before = glob(sys_get_temp_dir() . '/gkeys*') ?: [];
        $keys = $this->keys();
        $got = $keys->get();
        $this->assertSame($before, glob(sys_get_temp_dir() . '/gkeys*') ?: []); // 置き場の外に何も作らない
        $this->assertFileDoesNotExist($this->cache);
        $this->assertSame('k1', $got['keys'][0]['kid']);
        $this->assertStringNotContainsString('k1', (string) file_get_contents($log));
        $this->assertNotSame('', (string) file_get_contents($log));
    }

    private function makeStaleThenFail(): GoogleKeys
    {
        $keys = $this->keys();
        $keys->get();
        $this->clock->advance(1000);
        $this->response = new \RuntimeException('down');
        return $keys;
    }

    public function testFailedFetchIsNotRetriedWithin60Seconds(): void
    {
        $keys = $this->makeStaleThenFail();
        for ($i = 0; $i < 5; $i++) {
            $this->assertSame('k1', $keys->get()['keys'][0]['kid']);
        }
        $this->assertSame(2, $this->calls); // 最初の成功 1 + 失敗 1
        $this->clock->advance(61);
        $keys->get();
        $this->assertSame(3, $this->calls);
        // 別のインスタンス（別のリクエスト）でも、ファイルの記録で控える
        $this->keys()->get();
        $this->assertSame(3, $this->calls);
    }

    public function testNoCacheFailedFetchIsNotRetriedWithin60Seconds(): void
    {
        $this->response = new \RuntimeException('down');
        $keys = $this->keys();
        for ($i = 0; $i < 5; $i++) {
            try {
                $keys->get();
                $this->fail('KeysUnavailable が出るはず');
            } catch (KeysUnavailable) {
            }
        }
        $this->assertSame(1, $this->calls);
        try {
            $this->keys()->get(); // 別のリクエスト
            $this->fail('KeysUnavailable が出るはず');
        } catch (KeysUnavailable) {
        }
        $this->assertSame(1, $this->calls);
        $this->clock->advance(61);
        $this->response = $this->ok(100);
        $this->assertSame('k1', $this->keys()->get()['keys'][0]['kid']);
        $this->assertSame(2, $this->calls);
    }

    public function testGetThenRefreshFetchesOnceWhenFailing(): void
    {
        $keys = $this->makeStaleThenFail();
        $keys->get();
        $keys->refresh();
        $this->assertSame(2, $this->calls);
    }

    public function testUnwritableCacheLimitsFetchesInMemory(): void
    {
        $this->cache = $this->dir . '/missing-dir/keys.json';
        $this->response = new \RuntimeException('down');
        $keys = $this->keys();
        for ($i = 0; $i < 3; $i++) {
            try {
                $keys->get();
            } catch (KeysUnavailable) {
            }
        }
        $this->assertSame(1, $this->calls);
    }
}
