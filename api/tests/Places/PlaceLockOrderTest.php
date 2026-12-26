<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Places;

/**
 * 場所を消す・最初の場所を作るときは、トランザクションの最初の文で、利用者の行を押さえること（順は、利用者 → 場所）。
 * 同じ人の同時の削除で 0 個にならないように、数える読みは、利用者の行のロックの後に置く。
 * 1 本目の接続（$this->pdo）が利用者の行を押さえたまま、2 本目の接続で Places を呼ぶ。
 * 2 本目は、利用者の行のロックの待ちで時間切れ（1205）になり、その前に場所の行を読む・書く文を送っていないこと。
 */
final class PlaceLockOrderTest extends PlaceCase
{
    /** @param \Closure(Places, int $ownerId, int $placeId): void $call */
    private function assertWaitsForUserFirst(\Closure $call, bool $twoPlaces): void
    {
        $a = $this->login('a@example.com');
        $placeId = $this->firstPlaceOf($a['id']);
        if ($twoPlaces) {
            $this->place($a['cookies'], '実家');
        } else {
            $this->pdo->prepare('DELETE FROM places WHERE owner_id = ?')->execute([$a['id']]);
        }
        $before = $this->pdo->query('SELECT * FROM places ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $places = new Places($second, $this->clock->closure());

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$a['id']]);
        $second->sqls = [];
        try {
            $call($places, $a['id'], $placeId);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $this->assertSame('BEGIN', $second->sqls[0] ?? null, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM users WHERE id = \? FOR UPDATE/', $inTransaction[0]);
        // 1 本目は、場所の行を待たずに押さえられる（2 本目は、場所の行を押さえていない）
        $this->pdo->query('SELECT id FROM places FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, $this->pdo->query('SELECT * FROM places ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
        $this->assertFalse($second->inTransaction());
    }

    public function testDeleteLocksUserFirst(): void
    {
        $this->assertWaitsForUserFirst(static function (Places $places, int $ownerId, int $placeId): void {
            $places->delete($placeId, $ownerId);
        }, true);
    }

    public function testEnsureFirstLocksUserFirst(): void
    {
        $this->assertWaitsForUserFirst(static function (Places $places, int $ownerId): void {
            $places->ensureFirst($ownerId);
        }, false);
    }
}
