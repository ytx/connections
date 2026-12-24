<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Items;
use App\Places\Places;

/**
 * 実物の変更と削除も、場所の行を先にロックすること（位置の保存・実物の追加と同じ順。逆の順はデッドロックになる）。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Items を呼ぶ。
 * 2 本目は、場所の行のロックの待ちで時間切れ（1205）になり、その前に実物の行へ書き込む文を送っていないこと。
 * トランザクションを始めた後の最初の文が、場所の行のロックであること（ロックの前に、ロックなしで読まない）。
 * 場所の id をトランザクションの前に読んだ後で、実物が別の場所のものに変わった・消えたときは、何も書き換えないこと。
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
        // トランザクションを始めた後の最初の文が、場所の行のロック（そこで時間切れになった）
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, $begin + 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        // それまでに、実物の行を書き換える・押さえる文は送っていない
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

    /**
     * 場所の id を読んだ後、トランザクションを始める直前に、1 本目の接続で $change を実行する。
     * 実物の変更・削除は、何も書き換えず、見つからない扱い（false）になること
     *
     * @param \Closure(int $itemId, int $otherPlaceId): void $change
     * @param \Closure(Items, int, int): bool $call
     */
    private function assertChangedBeforeLockIsNotFound(\Closure $change, \Closure $call): void
    {
        [$ownerId, , $itemId] = $this->fixture();
        $cookies = $this->login('a@example.com')['cookies'];
        $other = $this->place($cookies, '実家');

        $second = RecordingPdo::open();
        $places = new Places($second, $this->clock->closure());
        $items = new Items($second, $this->clock->closure(), $places);
        // 場所の id を読んだ後、トランザクションを始める直前に変える。変えた後の中身を覚えておく
        $before = null;
        $second->beforeBegin = function () use ($change, $itemId, $other, &$before): void {
            $change($itemId, $other['id']);
            $before = $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
        };

        $this->assertFalse($call($items, $itemId, $ownerId));
        $this->assertNotNull($before, 'トランザクションの前に変わっていない');
        $this->assertSame($before, $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
        $this->assertFalse($second->inTransaction());
    }

    private function moveToOtherPlace(): \Closure
    {
        return function (int $itemId, int $otherPlaceId): void {
            $this->pdo->prepare('UPDATE items SET place_id = ? WHERE id = ?')->execute([$otherPlaceId, $itemId]);
        };
    }

    private function remove(): \Closure
    {
        return function (int $itemId): void {
            $this->pdo->prepare('DELETE FROM items WHERE id = ?')->execute([$itemId]);
        };
    }

    public function testUpdateOfItemMovedBeforeLockIsNotFound(): void
    {
        $this->assertChangedBeforeLockIsNotFound($this->moveToOtherPlace(), static function (Items $items, int $itemId, int $ownerId): bool {
            return $items->update($itemId, $ownerId, '変えた', 2.5);
        });
    }

    public function testDeleteOfItemMovedBeforeLockIsNotFound(): void
    {
        $this->assertChangedBeforeLockIsNotFound($this->moveToOtherPlace(), static function (Items $items, int $itemId, int $ownerId): bool {
            return $items->delete($itemId, $ownerId);
        });
    }

    public function testUpdateOfItemRemovedBeforeLockIsNotFound(): void
    {
        $this->assertChangedBeforeLockIsNotFound($this->remove(), static function (Items $items, int $itemId, int $ownerId): bool {
            return $items->update($itemId, $ownerId, '変えた', 2.5);
        });
    }

    public function testDeleteOfItemRemovedBeforeLockIsNotFound(): void
    {
        $this->assertChangedBeforeLockIsNotFound($this->remove(), static function (Items $items, int $itemId, int $ownerId): bool {
            return $items->delete($itemId, $ownerId);
        });
    }

    public function testPlaceIdOf(): void
    {
        [, $placeId, $itemId] = $this->fixture();
        $places = new Places($this->pdo, $this->clock->closure());
        $items = new Items($this->pdo, $this->clock->closure(), $places);
        $this->assertSame($placeId, $items->placeIdOf($itemId));
        $this->assertNull($items->placeIdOf($itemId + 1000));
    }
}
