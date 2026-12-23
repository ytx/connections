<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Items;
use App\Places\Places;
use Tests\TestDb;

/**
 * 実物の変更と削除も、場所の行を先にロックすること（位置の保存・実物の追加と同じ順。逆の順はデッドロックになる）。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Items を呼ぶ。
 * 2 本目は、場所の行のロックの待ちで時間切れ（1205）になり、その前に実物の行へ書き込む文を送っていないこと。
 */
final class ItemLockOrderTest extends PlaceCase
{
    /** @return array{0:int, 1:int, 2:int} 持ち主の id、場所の id、実物の id */
    private function fixture(): array
    {
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $def = $this->create($a['cookies']);
        $item = $this->item($a['cookies'], $place['id'], $def['id'], ['name' => '元']);
        return [$a['id'], $place['id'], $item['id']];
    }

    /** @param \Closure(Items, int, int, int): void $call */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        [$ownerId, $placeId, $itemId] = $this->fixture();
        $before = $this->pdo->query('SELECT * FROM items')->fetchAll(\PDO::FETCH_ASSOC);

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $places = new Places($second, $this->clock->closure());
        $items = new Items($second, $this->clock->closure(), $places);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$placeId]);
        $second->sqls = [];
        try {
            $call($items, $itemId, $ownerId, $placeId);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        // 時間切れになった文は、場所の行のロック。それまでに、実物の行を書き換える・押さえる文は送っていない
        $last = (string) end($second->sqls);
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $last);
        foreach ($second->sqls as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(UPDATE|DELETE)\b|FROM items\b[^()]*FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、実物の行を待たずに押さえられる（2 本目は、実物の行を押さえていない）
        $st = $this->pdo->prepare('SELECT id FROM items WHERE id = ? FOR UPDATE NOWAIT');
        $st->execute([$itemId]);
        $this->assertSame($itemId, (int) $st->fetchColumn());
        $this->pdo->rollBack();

        $this->assertSame($before, $this->pdo->query('SELECT * FROM items')->fetchAll(\PDO::FETCH_ASSOC));
        $this->assertFalse($second->inTransaction());
    }

    public function testDeleteLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Items $items, int $itemId, int $ownerId): void {
            $items->delete($itemId, $ownerId);
        });
    }

    public function testUpdateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Items $items, int $itemId, int $ownerId): void {
            $items->update($itemId, $ownerId, '変えた', null);
        });
    }

    public function testLayoutLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Items $items, int $itemId, int $ownerId, int $placeId): void {
            $items->layout($placeId, $ownerId, [['id' => $itemId, 'x' => 5, 'y' => 5]]);
        });
    }
}

/** 送った文を覚える PDO（どの文でロックを待ったかを見るため） */
final class RecordingPdo extends \PDO
{
    /** @var list<string> */
    public array $sqls = [];

    public static function open(): self
    {
        $db = TestDb::values()['db'];
        return new self(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], $db['port'], $db['name']),
            $db['user'],
            $db['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_EMULATE_PREPARES => false],
        );
    }

    public function prepare(string $query, array $options = []): \PDOStatement|false
    {
        $this->sqls[] = $query;
        return parent::prepare($query, $options);
    }
}
