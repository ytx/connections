<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Items;
use App\Places\Placement;
use App\Places\Places;
use App\Places\Rooms;

/**
 * 実物を置く・外す、部屋の中の位置の保存も、トランザクションの最初の文で、場所の行を押さえること。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Placement を呼ぶ。
 * 2 本目は、場所の行のロックの待ちで時間切れ（1205）になり、その前に書き込む文やロックの文を送っていないこと。
 */
final class PlacementLockOrderTest extends PlaceCase
{
    /** @return array{0:int, 1:int, 2:int, 3:int, 4:int} 持ち主の id、場所の id、部屋の id、家具の id、置いた実物の id */
    private function fixture(): array
    {
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $desk = $this->furniture($a['cookies'], $room['id']);
        $def = $this->create($a['cookies']);
        $item = $this->item($a['cookies'], $place['id'], $def['id']);
        $this->placeItem($a['cookies'], $item['id'], $room['id']);
        return [$a['id'], $place['id'], $room['id'], $desk['id'], $item['id']];
    }

    private function repo(\PDO $pdo): Placement
    {
        $places = new Places($pdo, $this->clock->closure());
        return new Placement($pdo, $places, new Items($pdo, $this->clock->closure(), $places), new Rooms($pdo, $this->clock->closure(), $places));
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM furniture ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    /** @param \Closure(Placement, int $roomId, int $furnitureId, int $itemId, int $ownerId): void $call */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        [$ownerId, $placeId, $roomId, $furnitureId, $itemId] = $this->fixture();
        $before = $this->snapshot();

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $repo = $this->repo($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$placeId]);
        $second->sqls = [];
        try {
            $call($repo, $roomId, $furnitureId, $itemId, $ownerId);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, $begin + 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        $this->assertNotSame(0, $begin, 'トランザクションの前に、場所の id を読んでいない');
        foreach (array_slice($second->sqls, 0, $begin) as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(INSERT|UPDATE|DELETE)\b|FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、実物・家具・定義の行を待たずに押さえられる
        $st = $this->pdo->prepare('SELECT id FROM items WHERE id = ? FOR UPDATE NOWAIT');
        $st->execute([$itemId]);
        $this->assertSame($itemId, (int) $st->fetchColumn());
        $this->pdo->query('SELECT id FROM furniture FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->query('SELECT id FROM definitions FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testPlaceLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Placement $repo, int $roomId, int $furnitureId, int $itemId, int $ownerId): void {
            $repo->place($itemId, $ownerId, ['room_id' => $roomId, 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 90, 'height_cm' => null]);
        });
    }

    public function testRemoveLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Placement $repo, int $roomId, int $furnitureId, int $itemId, int $ownerId): void {
            $repo->place($itemId, $ownerId, null);
        });
    }

    public function testLayoutLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Placement $repo, int $roomId, int $furnitureId, int $itemId, int $ownerId): void {
            $repo->layout($roomId, $ownerId, [['id' => $furnitureId, 'x_cm' => 0, 'y_cm' => 0]], [['id' => $itemId, 'x_cm' => 5, 'y_cm' => 5]]);
        });
    }

    public function testRotateLayoutLocksPlaceFirst(): void
    {
        // 家具を回す（大きさと向きを付けた位置の保存）も、同じ順
        $this->assertWaitsForPlaceFirst(static function (Placement $repo, int $roomId, int $furnitureId, int $itemId, int $ownerId): void {
            $repo->layout($roomId, $ownerId, [['id' => $furnitureId, 'x_cm' => 80, 'y_cm' => 20, 'width_cm' => 60, 'depth_cm' => 120]], [['id' => $itemId, 'x_cm' => 120, 'y_cm' => 70, 'rotation' => 90]]);
        });
    }

    public function testPlaceOfItemRemovedBeforeLockIsNotFound(): void
    {
        [$ownerId, , $roomId, , $itemId] = $this->fixture();
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $second->beforeBegin = function () use ($itemId): void {
            $this->pdo->prepare('DELETE FROM items WHERE id = ?')->execute([$itemId]);
        };
        $this->assertFalse($repo->place($itemId, $ownerId, ['room_id' => $roomId, 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null]));
        $this->assertFalse($second->inTransaction());
    }

    public function testLayoutOfRoomRemovedBeforeLockIsNotFound(): void
    {
        [$ownerId, , $roomId, $furnitureId] = $this->fixture();
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $before = null;
        $second->beforeBegin = function () use ($roomId, &$before): void {
            $this->pdo->prepare('DELETE FROM rooms WHERE id = ?')->execute([$roomId]);
            $before = $this->snapshot();
        };
        $this->assertFalse($repo->layout($roomId, $ownerId, [['id' => $furnitureId, 'x_cm' => 0, 'y_cm' => 0]], []));
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testPlaceIntoRoomRemovedBeforeLockIsRejected(): void
    {
        [$ownerId, , $roomId, , $itemId] = $this->fixture();
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $second->beforeBegin = function () use ($roomId): void {
            $this->pdo->prepare('DELETE FROM rooms WHERE id = ?')->execute([$roomId]);
        };
        try {
            $repo->place($itemId, $ownerId, ['room_id' => $roomId, 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null]);
            $this->fail('断られない');
        } catch (\App\Places\InvalidPlacement $e) {
            $this->assertSame('room_id', $e->field);
        }
        $this->assertFalse($second->inTransaction());
    }

    public function testCreateInRoomLocksPlaceFirst(): void
    {
        // 配置図から実物を作る（Placement::create）も、トランザクションの最初の文で、場所の行を押さえる
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $def = $this->create($a['cookies']);
        $before = $this->snapshot();

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $repo = $this->repo($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$place['id']]);
        $second->sqls = [];
        try {
            $repo->create($place['id'], $a['id'], $def['id'], null, ['room_id' => $room['id'], 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null]);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $this->assertSame('BEGIN', $second->sqls[0] ?? null, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        // 1 本目は、定義と部屋の行を待たずに押さえられる
        $this->pdo->query('SELECT id FROM definitions FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->query('SELECT id FROM rooms FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testCreateInRoomRemovedBeforeLockLeavesNoItem(): void
    {
        // 確かめた後に部屋が消された：置くのに失敗し、置かれていない実物も残らない
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $def = $this->create($a['cookies']);
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $second->beforeBegin = function () use ($room): void {
            $this->pdo->prepare('DELETE FROM rooms WHERE id = ?')->execute([$room['id']]);
        };
        try {
            $repo->create($place['id'], $a['id'], $def['id'], null, ['room_id' => $room['id'], 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null]);
            $this->fail('断られない');
        } catch (\App\Places\InvalidPlacement $e) {
            $this->assertSame('room_id', $e->field);
        }
        $this->assertFalse($second->inTransaction());
        $this->assertSame(0, $this->rows('items'));
    }

    public function testCreateWithDefinitionTurnedCableBeforeLockIsRejected(): void
    {
        // 確かめた後に、定義がケーブルに変えられた（実物の無い定義は、種類を変えられる）：ロックの後に読み直して断る
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $def = $this->create($a['cookies']);
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $second->beforeBegin = function () use ($def): void {
            $this->pdo->prepare("UPDATE definitions SET kind = 'cable' WHERE id = ?")->execute([$def['id']]);
        };
        try {
            $repo->create($place['id'], $a['id'], $def['id'], null, ['room_id' => $room['id'], 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null]);
            $this->fail('断られない');
        } catch (\App\Places\InvalidPlacement $e) {
            $this->assertSame(['definition_id', 'ケーブルは、部屋には置けません'], [$e->field, $e->getMessage()]);
        }
        $this->assertFalse($second->inTransaction());
        $this->assertSame(0, $this->rows('items'));
    }
}
