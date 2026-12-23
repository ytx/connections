<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Connections;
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
        $places = new Places($second, $this->clock->closure());
        $connections = new Connections($second, $this->clock->closure(), $places, new Items($second, $this->clock->closure(), $places));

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

    public function testConnectViaNewCableLocksPlaceFirst(): void
    {
        $this->assertLocksPlaceFirst(static function (Connections $c, array $f): void {
            $c->connect($f['place'], $f['owner'], ['item_id' => $f['tv'], 'port_id' => $f['tvPort']], ['item_id' => $f['stick'], 'port_id' => $f['stickPort']], ['definition_id' => $f['cableDef'], 'x' => 0, 'y' => 0]);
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

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }
}
