<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Furniture;
use App\Places\Places;
use App\Places\Rooms;

/**
 * 家具を置く・変える・消すときも、トランザクションの最初の文で、場所の行を押さえること（部屋の書き込みと同じ順）。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Furniture を呼ぶ。
 * 2 本目は、場所の行のロックの待ちで時間切れ（1205）になり、その前に部屋・家具の行へ書き込む文やロックの文を送っていないこと。
 */
final class FurnitureLockOrderTest extends PlaceCase
{
    /** @return array{0:int, 1:int, 2:int, 3:int} 持ち主の id、場所の id、部屋の id、家具の id */
    private function fixture(): array
    {
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $desk = $this->furniture($a['cookies'], $room['id']);
        return [$a['id'], $place['id'], $room['id'], $desk['id']];
    }

    private function furnitureRepo(\PDO $pdo): Furniture
    {
        $places = new Places($pdo, $this->clock->closure());
        return new Furniture($pdo, $this->clock->closure(), $places, new Rooms($pdo, $this->clock->closure(), $places));
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM rooms ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM furniture ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    /** @param \Closure(Furniture, int $roomId, int $furnitureId, int $ownerId): void $call */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        [$ownerId, $placeId, $roomId, $furnitureId] = $this->fixture();
        $before = $this->snapshot();

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $repo = $this->furnitureRepo($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$placeId]);
        $second->sqls = [];
        try {
            $call($repo, $roomId, $furnitureId, $ownerId);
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
        // トランザクションの前の文（場所の id を知るための読み）は、書き込みも、ロックもしない
        $this->assertNotSame(0, $begin, 'トランザクションの前に、場所の id を読んでいない');
        foreach (array_slice($second->sqls, 0, $begin) as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(INSERT|UPDATE|DELETE)\b|FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、部屋と家具の行を待たずに押さえられる
        $this->pdo->query('SELECT id FROM rooms FOR UPDATE NOWAIT')->fetchAll();
        $st = $this->pdo->prepare('SELECT id FROM furniture WHERE id = ? FOR UPDATE NOWAIT');
        $st->execute([$furnitureId]);
        $this->assertSame($furnitureId, (int) $st->fetchColumn());
        $this->pdo->rollBack();

        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testCreateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Furniture $repo, int $roomId, int $furnitureId, int $ownerId): void {
            $repo->create($roomId, $ownerId, '棚', 0, 0, 40, 30);
        });
    }

    public function testUpdateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Furniture $repo, int $roomId, int $furnitureId, int $ownerId): void {
            $repo->update($furnitureId, $ownerId, '作業机', 150, 70);
        });
    }

    public function testDeleteLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Furniture $repo, int $roomId, int $furnitureId, int $ownerId): void {
            $repo->delete($furnitureId, $ownerId);
        });
    }

    /**
     * 場所の id を読んだ後、トランザクションを始める直前に家具が消えたら、何もせず見つからない扱い（false）
     *
     * @param \Closure(Furniture, int $furnitureId, int $ownerId): bool $call
     */
    private function assertRemovedBeforeLockIsNotFound(\Closure $call): void
    {
        [$ownerId, , , $furnitureId] = $this->fixture();
        $second = RecordingPdo::open();
        $repo = $this->furnitureRepo($second);
        $before = null;
        $second->beforeBegin = function () use ($furnitureId, &$before): void {
            $this->pdo->prepare('DELETE FROM furniture WHERE id = ?')->execute([$furnitureId]);
            $before = $this->snapshot();
        };
        $this->assertFalse($call($repo, $furnitureId, $ownerId));
        $this->assertNotNull($before, 'トランザクションの前に変わっていない');
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testUpdateOfFurnitureRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Furniture $repo, int $furnitureId, int $ownerId): bool => $repo->update($furnitureId, $ownerId, '作業机', 150, 70));
    }

    public function testDeleteOfFurnitureRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Furniture $repo, int $furnitureId, int $ownerId): bool => $repo->delete($furnitureId, $ownerId));
    }

    public function testCreateInRoomRemovedBeforeLockIsNotFound(): void
    {
        [$ownerId, , $roomId] = $this->fixture();
        $second = RecordingPdo::open();
        $repo = $this->furnitureRepo($second);
        $second->beforeBegin = function () use ($roomId): void {
            $this->pdo->prepare('DELETE FROM rooms WHERE id = ?')->execute([$roomId]);
        };
        try {
            $repo->create($roomId, $ownerId, '棚', 0, 0, 40, 30);
            $this->fail('見つからない扱いにならない');
        } catch (\OutOfBoundsException) {
        }
        $this->assertSame(0, $this->rows('furniture'));
        $this->assertFalse($second->inTransaction());
    }

    public function testFindAndInLockedPlace(): void
    {
        [, $placeId, $roomId, $furnitureId] = $this->fixture();
        $repo = $this->furnitureRepo($this->pdo);
        $this->assertSame(
            ['id' => $furnitureId, 'room_id' => $roomId, 'place_id' => $placeId, 'name' => '机', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 120, 'depth_cm' => 60],
            $repo->find($furnitureId),
        );
        $this->assertNull($repo->find($furnitureId + 1000));
        $this->assertSame($repo->find($furnitureId), $repo->inLockedPlace($furnitureId, $placeId));
        $this->assertNull($repo->inLockedPlace($furnitureId, $placeId + 1000));
    }
}
