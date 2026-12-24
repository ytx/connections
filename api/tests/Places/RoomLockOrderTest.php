<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Places;
use App\Places\Rooms;
use Tests\TestDb;

/**
 * 部屋の作成・変更・削除も、トランザクションの最初の文で、場所の行を押さえること（実物の書き込みと同じ順）。
 * 1 本目の接続（$this->pdo）が場所の行を押さえたまま、2 本目の接続で Rooms を呼ぶ。
 * 2 本目は、場所の行のロックの待ちで時間切れ（1205）になり、その前に部屋・家具・実物の行へ書き込む文を送っていないこと。
 * 部屋を消すと外部キーで実物の room_id が NULL になる（実物の行の書き換え）ので、これも場所の行のロックの後であること。
 */
final class RoomLockOrderTest extends PlaceCase
{
    /**
     * テーブルを消して終える。テストの DB は、稽古のデプロイ（scripts/rehearse-deploy.sh）の DB と同じなので、
     * 最後に動くテストがテーブルを残すと、稽古の migrate が「適用なし」になり、新しい migration を確かめられない
     */
    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
        parent::tearDown();
    }

    /** @return array{0:int, 1:int, 2:int} 持ち主の id、場所の id、部屋の id */
    private function fixture(): array
    {
        $a = $this->login('a@example.com');
        $place = $this->place($a['cookies']);
        $room = $this->room($a['cookies'], $place['id']);
        $def = $this->create($a['cookies']);
        $item = $this->item($a['cookies'], $place['id'], $def['id']);
        $this->pdo->prepare('UPDATE items SET room_id = ?, plan_x_cm = 10, plan_y_cm = 10 WHERE id = ?')->execute([$room['id'], $item['id']]);
        return [$a['id'], $place['id'], $room['id']];
    }

    private function rooms(\PDO $pdo): Rooms
    {
        return new Rooms($pdo, $this->clock->closure(), new Places($pdo, $this->clock->closure()));
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM rooms ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    /** @param \Closure(Rooms, int $roomId, int $ownerId, int $placeId): void $call */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        [$ownerId, $placeId, $roomId] = $this->fixture();
        $before = $this->snapshot();

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $rooms = $this->rooms($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$placeId]);
        $second->sqls = [];
        try {
            $call($rooms, $roomId, $ownerId, $placeId);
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
        foreach (array_slice($second->sqls, 0, $begin) as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(INSERT|UPDATE|DELETE)\b|FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、部屋と実物の行を待たずに押さえられる
        $st = $this->pdo->prepare('SELECT id FROM rooms WHERE id = ? FOR UPDATE NOWAIT');
        $st->execute([$roomId]);
        $this->assertSame($roomId, (int) $st->fetchColumn());
        $this->pdo->query('SELECT id FROM items FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testCreateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Rooms $rooms, int $roomId, int $ownerId, int $placeId): void {
            $rooms->create($placeId, $ownerId, '居間', 500, 400);
        });
    }

    public function testUpdateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Rooms $rooms, int $roomId, int $ownerId): void {
            $rooms->update($roomId, $ownerId, '寝室', 360, 270);
        });
    }

    public function testDeleteLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Rooms $rooms, int $roomId, int $ownerId): void {
            $rooms->delete($roomId, $ownerId);
        });
    }

    /**
     * 場所の id を読んだ後、トランザクションを始める直前に部屋が消えたら、何もせず見つからない扱い（false）
     *
     * @param \Closure(Rooms, int $roomId, int $ownerId): bool $call
     */
    private function assertRemovedBeforeLockIsNotFound(\Closure $call): void
    {
        [$ownerId, , $roomId] = $this->fixture();
        $second = RecordingPdo::open();
        $rooms = $this->rooms($second);
        $before = null;
        $second->beforeBegin = function () use ($roomId, &$before): void {
            $this->pdo->prepare('DELETE FROM rooms WHERE id = ?')->execute([$roomId]);
            $before = $this->snapshot();
        };
        $this->assertFalse($call($rooms, $roomId, $ownerId));
        $this->assertNotNull($before, 'トランザクションの前に変わっていない');
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    public function testUpdateOfRoomRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Rooms $rooms, int $roomId, int $ownerId): bool => $rooms->update($roomId, $ownerId, '寝室', 360, 270));
    }

    public function testDeleteOfRoomRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Rooms $rooms, int $roomId, int $ownerId): bool => $rooms->delete($roomId, $ownerId));
    }

    public function testFindAndInLockedPlace(): void
    {
        [, $placeId, $roomId] = $this->fixture();
        $rooms = $this->rooms($this->pdo);
        $this->assertSame(['id' => $roomId, 'place_id' => $placeId, 'name' => '書斎', 'width_cm' => 400, 'depth_cm' => 300], $rooms->find($roomId));
        $this->assertNull($rooms->find($roomId + 1000));
        $this->assertSame($rooms->find($roomId), $rooms->inLockedPlace($roomId, $placeId));
        $this->assertNull($rooms->inLockedPlace($roomId, $placeId + 1000));
    }
}
