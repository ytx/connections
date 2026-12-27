<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Connections;
use App\Places\DiagramItems;
use App\Places\Diagrams;
use App\Places\InvalidConnection;
use App\Places\Items;
use App\Places\Places;

/**
 * 結線を作る・外す・替えるトランザクションは、最初の文で場所の行をロックすること。
 * ロックの前に、トランザクションの中でロックなしで読むと、REPEATABLE READ の読み取りの時点がロックの待ちの前に決まり、
 * 待っている間に、ほかのリクエストが作った結線が見えなくなる（1 つのポートに 2 つの結線ができうる）。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Connections を呼ぶ。
 * 2 本目は場所の行のロックの待ちで時間切れ（1205）になり、トランザクションの中で、その前に何も送っていないこと。
 */
final class ConnectionLockOrderTest extends PlaceCase
{
    /** @var array{owner:int, place:int, tv:int, tvPort:int, stick:int, stickPort:int, cable:int, cableDef:int, connection:int} */
    private array $f;

    protected function setUp(): void
    {
        parent::setUp();
        $a = $this->login('a@example.com');
        $c = $a['cookies'];
        $place = $this->place($c);
        $tv = $this->definitionWith($c, 'device', [['hdmi', 'female'], ['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($c, 'device', [['hdmi', 'male']], 'スティック');
        $cable = $this->definitionWith($c, 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'HDMI ケーブル');
        $t = $this->item($c, $place['id'], $tv['id']);
        $s = $this->item($c, $place['id'], $stick['id']);
        $k = $this->item($c, $place['id'], $cable['id']);
        $res = $this->connect($c, $place['id'], [$t['id'], $tv['ports'][1]], [$k['id'], $cable['ports'][0]]);
        $this->assertSame(201, $res->status);
        $this->f = [
            'owner' => $a['id'], 'place' => $place['id'], 'tv' => $t['id'], 'tvPort' => $tv['ports'][0],
            'stick' => $s['id'], 'stickPort' => $stick['ports'][0], 'cable' => $k['id'], 'cableDef' => $cable['id'],
            'connection' => $res->body['connections'][0]['id'],
        ];
    }

    /** @param \Closure(Connections, array<string,int>): void $call */
    private function assertLocksPlaceFirst(\Closure $call): void
    {
        $before = $this->snapshot();
        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $connections = $this->connections($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$this->f['place']]);
        $second->sqls = [];
        try {
            $call($connections, $this->f);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $this->pdo->rollBack();

        // トランザクションを始めた後の最初の文が、場所の行のロック（そこで時間切れになった）
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, $begin + 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testConnectLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->connect($f['place'], $f['owner'], ['item_id' => $f['tv'], 'port_id' => $f['tvPort']], ['item_id' => $f['stick'], 'port_id' => $f['stickPort']], null);
        });
    }

    public function testConnectWithDiagramLocksPlaceFirst(): void
    {
        // 新しいケーブルを作らないときも、送った図の確かめは、場所の行のロックの後
        $this->assertLocksPlaceFirst(function (Connections $c, array $f): void {
            $c->connect($f['place'], $f['owner'], ['item_id' => $f['tv'], 'port_id' => $f['tvPort']], ['item_id' => $f['stick'], 'port_id' => $f['stickPort']], null, $this->wholeOf($f['place']));
        });
    }

    public function testDiagramRemovedBeforeLockIsRejected(): void
    {
        // トランザクションの直前に図が消されても、ロックの後に読み直すので、消えた図を受けない（何も書き換えない）
        $second = RecordingPdo::open();
        $whole = $this->wholeOf($this->f['place']);
        $second->beforeBegin = function () use ($second, $whole): void {
            $second->beforeBegin = null;
            $this->pdo->prepare('DELETE FROM diagrams WHERE id = ?')->execute([$whole]);
        };
        $before = $this->snapshot();
        try {
            $this->connections($second)->connect(
                $this->f['place'],
                $this->f['owner'],
                ['item_id' => $this->f['tv'], 'port_id' => $this->f['tvPort']],
                ['item_id' => $this->f['stick'], 'port_id' => $this->f['stickPort']],
                null,
                $whole,
            );
            $this->fail('消えた図を受けた');
        } catch (InvalidConnection $e) {
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $e->fields);
        }
        $this->assertSame($before, $this->snapshot());
    }

    private function connections(\PDO $pdo): Connections
    {
        $places = new Places($pdo, $this->clock->closure());
        $diagramItems = new DiagramItems($pdo, $places, new Diagrams($pdo, $this->clock->closure(), $places));
        return new Connections($pdo, $this->clock->closure(), $places, new Items($pdo, $this->clock->closure(), $places, $diagramItems), $diagramItems);
    }

    public function testConnectViaNewCableLocksPlaceFirst(): void
    {
        $whole = $this->wholeOf($this->f['place']);
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f) use ($whole): void {
            $c->connect($f['place'], $f['owner'], ['item_id' => $f['tv'], 'port_id' => $f['tvPort']], ['item_id' => $f['stick'], 'port_id' => $f['stickPort']], ['definition_id' => $f['cableDef'], 'x' => 0, 'y' => 0], $whole);
        });
    }

    public function testDeleteLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->delete($f['connection'], $f['owner']);
        });
    }

    public function testSwapLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->swap($f['cable'], $f['owner'], ['definition_id' => $f['cableDef']]);
        });
    }

    public function testBypassLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->bypass($f['cable'], $f['owner']);
        });
    }

    public function testInsertCableLocksPlaceFirst(): void
    {
        $whole = $this->wholeOf($this->f['place']);
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f) use ($whole): void {
            $c->insertCable($f['connection'], $f['owner'], ['definition_id' => $f['cableDef'], 'x' => 0, 'y' => 0], $whole);
        });
    }

    public function testMoveLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->move($f['connection'], $f['owner'], ['item_id' => $f['tv'], 'port_id' => $f['tvPort']], ['item_id' => $f['stick'], 'port_id' => $f['stickPort']]);
        });
    }

    public function testMoveReadsAfterThePlaceLock(): void
    {
        $second = RecordingPdo::open();
        $from = $this->connections($this->pdo)->byIds([$this->f['connection']])[0]['a'];
        $this->connections($second)->move($this->f['connection'], $this->f['owner'], $from, ['item_id' => $this->f['tv'], 'port_id' => $this->f['tvPort']]);
        // 直接の結線を作るだけなので、定義の行は押さえない。結線の読み直しと、ポートの FOR SHARE が、場所の行のロックの後にある
        $all = implode("\n", $second->sqls);
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, $all);
        $in = array_slice($second->sqls, $begin + 1);
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $in[0], $all);
        foreach (['/FROM connections WHERE id = \? AND place_id = \?/', '/FROM definition_ports WHERE id IN .*FOR SHARE/s'] as $pattern) {
            $found = array_keys(array_filter($in, static fn (string $s): bool => preg_match($pattern, $s) === 1));
            $this->assertNotSame([], $found, $all);
            $this->assertGreaterThan(0, min($found), $all);
        }
    }

    public function testBypassReadsAfterThePlaceLock(): void
    {
        // ケーブルのもう一方の端を、スティックにつなぐ（両端がつながる）
        $this->connections($this->pdo)->connect(
            $this->f['place'],
            $this->f['owner'],
            ['item_id' => $this->f['stick'], 'port_id' => $this->f['stickPort']],
            ['item_id' => $this->f['cable'], 'port_id' => $this->portRowIds($this->f['cableDef'])[1]],
            null,
        );
        $second = RecordingPdo::open();
        $this->connections($second)->bypass($this->f['cable'], $this->f['owner']);
        $this->assertReadsAfterPlaceLock($second->sqls, '/FROM items i JOIN definitions d ON d\.id = i\.definition_id/');
    }

    public function testInsertCableReadsAfterThePlaceLock(): void
    {
        $direct = $this->connections($this->pdo)->connect(
            $this->f['place'],
            $this->f['owner'],
            ['item_id' => $this->f['tv'], 'port_id' => $this->f['tvPort']],
            ['item_id' => $this->f['stick'], 'port_id' => $this->f['stickPort']],
            null,
        )['connections'][0];
        $second = RecordingPdo::open();
        $this->connections($second)->insertCable($direct, $this->f['owner'], ['definition_id' => $this->f['cableDef'], 'x' => 0, 'y' => 0], $this->wholeOf($this->f['place']));
        $this->assertReadsAfterPlaceLock($second->sqls, '/FROM connections WHERE id = \? AND place_id = \?/');
    }

    /**
     * トランザクションの最初の文が場所の行の FOR UPDATE で、対象の読み直しと、定義の FOR SHARE の読みは、その後にある
     *
     * @param list<string> $sqls
     */
    private function assertReadsAfterPlaceLock(array $sqls, string $reread): void
    {
        $all = implode("\n", $sqls);
        $begin = array_search('BEGIN', $sqls, true);
        $this->assertIsInt($begin, $all);
        $in = array_slice($sqls, $begin + 1);
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $in[0], $all);
        $rereads = array_keys(array_filter($in, static fn (string $s): bool => preg_match($reread, $s) === 1));
        $this->assertNotSame([], $rereads, $all);
        $this->assertGreaterThan(0, min($rereads), $all);
        $shares = array_keys(array_filter($in, static fn (string $s): bool => preg_match('/FROM definitions .*FOR SHARE/s', $s) === 1));
        $this->assertNotSame([], $shares, $all);
        $this->assertGreaterThan(0, min($shares), $all);
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }
}
