<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Config;
use App\Definitions\GenericCatalog;
use App\Http\Request;
use App\Kernel;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/**
 * 線を引いたとき（via が auto）の、文の順。
 * 選ぶための読み（端子、汎用のケーブル、いまの写し）はトランザクションの外。写しを作るトランザクション（利用者の行 → 元の定義）を
 * 終えてから、場所のトランザクション（最初の文が場所の行の FOR UPDATE）に入る。場所の行を押さえたまま、利用者の行をロックしない
 * （定義の登録は「利用者 → 定義」の順なので、「場所 → 利用者」の順を作ると、ほかの書き込みと絡みうる）。
 */
final class AutoCableLockOrderTest extends PlaceCase
{
    public function testCopyIsMadeBeforeThePlaceTransaction(): void
    {
        $a = $this->login('a@example.com');
        $c = $a['cookies'];
        $place = $this->place($c);
        $tv = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'テレビ');
        $monitor = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'モニタ');
        $t = $this->item($c, $place['id'], $tv['id']);
        $m = $this->item($c, $place['id'], $monitor['id']);
        (new GenericCatalog($this->pdo, $this->definitionsRepo()))->sync();

        $recording = RecordingPdo::open();
        $dir = PrivateDir::create();
        $kernel = new Kernel(
            new Config(TestDb::values()),
            fn (): \PDO => $recording,
            $dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            fn (): array => throw new \RuntimeException('使わない'),
            $this->clock->closure(),
        );
        $body = [
            'a' => ['item_id' => $t['id'], 'port_id' => $tv['ports'][0]],
            'b' => ['item_id' => $m['id'], 'port_id' => $monitor['ports'][0]],
            'via' => ['auto' => true, 'x' => 0, 'y' => 0],
            'diagram_id' => $this->wholeOf($place['id']),
        ];
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        try {
            $res = $kernel->handle(new Request('POST', "/places/{$place['id']}/connections", [], $headers, json_encode($body, JSON_THROW_ON_ERROR), $c));
        } finally {
            PrivateDir::remove($dir);
        }
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNotNull($res->body['item']);

        $sqls = $recording->sqls;
        $log = implode("\n", $sqls);
        $begins = array_keys($sqls, 'BEGIN', true);
        // 3 つ目からは、応答を作るための読み（定義を、同じ時点の内容として読む）
        $this->assertGreaterThanOrEqual(2, count($begins), $log);
        [$copyBegin, $placeBegin] = $begins;
        $placeEnd = $begins[2] ?? count($sqls);

        // 1 つ目より前に、選ぶための読み（この場所の実物のポート）がある。ロックはしない
        $outside = array_slice($sqls, 0, $copyBegin);
        $this->assertNotSame([], preg_grep('/definition_ports/', $outside), $log);
        $this->assertSame([], preg_grep('/FOR (UPDATE|SHARE)/', $outside), $log);

        // 写しを作るトランザクション：最初の文が利用者の行の FOR UPDATE、その後に元の定義の FOR UPDATE。場所の行には触れない
        $copy = array_slice($sqls, $copyBegin + 1, $placeBegin - $copyBegin - 1);
        $this->assertMatchesRegularExpression('/FROM users WHERE id = \? FOR UPDATE/', $copy[0], $log);
        $this->assertNotSame([], preg_grep('/FROM definitions WHERE id = \? FOR UPDATE/', $copy), $log);
        $this->assertSame([], preg_grep('/places/', $copy), $log);

        // 場所のトランザクション：最初の文が場所の行の FOR UPDATE。利用者の行をロックしない
        $inPlace = array_slice($sqls, $placeBegin + 1, $placeEnd - $placeBegin - 1);
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inPlace[0], $log);
        $this->assertSame([], preg_grep('/users[^;]*FOR (UPDATE|SHARE)/s', $inPlace), $log);
        $this->assertFalse($recording->inTransaction());
    }
}
