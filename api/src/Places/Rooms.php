<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 部屋のテーブルの読み書き。HTTP のことは知らない。
 * 部屋の持ち主は、場所の持ち主で決まる（rooms に持ち主の列は無い）。
 * 部屋を消すと、外部キーで、家具は一緒に消え、実物の room_id は NULL になる（実物そのものは残る）。
 *
 * ロックの順は Items と同じ：トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で部屋・家具・実物の行を読み書きする。部屋の id しか分からないときは、トランザクションの前に find で場所の id を読み、
 * 場所の行を押さえた後に inLockedPlace で読み直す（読んだ後に消えていれば、見つからない扱い）。
 * 部屋の削除は、外部キーで実物の行を書き換えるので、必ず場所の行のロックの後に行う
 * （実物の変更・削除は、場所の行のロックだけに頼っている）。
 *
 * @phpstan-type Room array{id:int, place_id:int, name:string, width_cm:int, depth_cm:int}
 */
final class Rooms
{
    public const MAX_PER_PLACE = 20;
    public const NAME_MAX = 60;
    public const TOO_MANY_MESSAGE = '1 つの場所の部屋は ' . self::MAX_PER_PLACE . ' 個までです';

    private const COLUMNS = 'id, place_id, name, width_cm, depth_cm';

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Places $places,
    ) {
    }

    /** 場所の部屋のすべて。作った順（id の順） @return list<Room> */
    public function inPlace(int $placeId): array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM rooms WHERE place_id = ? ORDER BY id');
        $st->execute([$placeId]);
        return array_map(self::room(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 部屋と、その場所の id。無ければ null。持ち主は確かめない（呼ぶ側が、場所の id で Places::ownedBy をたどる）。
     * トランザクションの外で、場所の id を知るのに使う。判断に使う読みは、場所の行を押さえた後の inLockedPlace で行う
     *
     * @return Room|null
     */
    public function find(int $roomId): ?array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM rooms WHERE id = ?');
        $st->execute([$roomId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? self::room($r) : null;
    }

    /**
     * 場所の行を押さえた後に、部屋を読み直す。その場所の部屋でなければ（消えた、別の場所のもの）null。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ
     *
     * @return Room|null
     */
    public function inLockedPlace(int $roomId, int $placeId): ?array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM rooms WHERE id = ? AND place_id = ?');
        $st->execute([$roomId, $placeId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? self::room($r) : null;
    }

    /**
     * 部屋を作る。場所の行を押さえてから数える（同じ場所への同時の追加は、ここで順に並ぶ）
     *
     * @return int 新しい部屋の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws TooManyRooms 場所の部屋が、すでに上限の数ある
     */
    public function create(int $placeId, int $ownerId, string $name, int $widthCm, int $depthCm): int
    {
        return $this->transaction(function () use ($placeId, $ownerId, $name, $widthCm, $depthCm): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM rooms WHERE place_id = ?');
            $st->execute([$placeId]);
            if ((int) $st->fetchColumn() >= self::MAX_PER_PLACE) {
                throw new TooManyRooms('部屋の数が上限です');
            }
            $now = $this->now();
            $this->pdo->prepare('INSERT INTO rooms (place_id, name, width_cm, depth_cm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$placeId, $name, $widthCm, $depthCm, $now, $now]);
            return (int) $this->pdo->lastInsertId();
        });
    }

    /**
     * 部屋の名前と大きさを変える。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、部屋がまだその場所のものかを読み直す
     *
     * 縮めた後の部屋から、家具の長方形、または置かれた実物の中心がはみ出すなら断る（判断の読みは、場所の行のロックの後）
     *
     * @return bool その人の部屋があったか
     * @throws OutOfRoom 家具・実物がはみ出す（右にはみ出せば width_cm、下だけなら depth_cm の欄）
     */
    public function update(int $roomId, int $ownerId, string $name, int $widthCm, int $depthCm): bool
    {
        $placeId = $this->find($roomId)['place_id'] ?? null;
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($roomId, $ownerId, $name, $widthCm, $depthCm, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null || $this->inLockedPlace($roomId, $placeId) === null) {
                return false;
            }
            $st = $this->pdo->prepare('SELECT COALESCE(MAX(x_cm + width_cm), 0), COALESCE(MAX(y_cm + depth_cm), 0) FROM furniture WHERE room_id = ?');
            $st->execute([$roomId]);
            [$right, $bottom] = array_map('intval', $st->fetch(\PDO::FETCH_NUM));
            // 置かれた実物は、中心が部屋の中にあること（中心がちょうど壁の上なら収まる）
            $st = $this->pdo->prepare('SELECT COALESCE(MAX(plan_x_cm), 0), COALESCE(MAX(plan_y_cm), 0) FROM items WHERE room_id = ? AND place_id = ?');
            $st->execute([$roomId, $placeId]);
            [$itemX, $itemY] = array_map('intval', $st->fetch(\PDO::FETCH_NUM));
            $right = max($right, $itemX);
            $bottom = max($bottom, $itemY);
            if ($right > $widthCm) {
                throw new OutOfRoom('width_cm');
            }
            if ($bottom > $depthCm) {
                throw new OutOfRoom('depth_cm');
            }
            // 同じ内容・同じ時刻では、変わった行の数が 0 になるので、あるかどうかは上の読みで決める
            $this->pdo->prepare('UPDATE rooms SET name = ?, width_cm = ?, depth_cm = ?, updated_at = ? WHERE id = ? AND place_id = ?')
                ->execute([$name, $widthCm, $depthCm, $this->now(), $roomId, $placeId]);
            return true;
        });
    }

    /**
     * 部屋を消す（家具は外部キーで消え、実物の room_id は NULL になる）。ほかの人の部屋は消さない。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、place_id も条件に入れて消す
     *
     * @return bool 消したか
     */
    public function delete(int $roomId, int $ownerId): bool
    {
        $placeId = $this->find($roomId)['place_id'] ?? null;
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($roomId, $ownerId, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $st = $this->pdo->prepare('DELETE FROM rooms WHERE id = ? AND place_id = ?');
            $st->execute([$roomId, $placeId]);
            return $st->rowCount() > 0;
        });
    }

    /** @param array<string,mixed> $r @return Room */
    private static function room(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'place_id' => (int) $r['place_id'],
            'name' => (string) $r['name'],
            'width_cm' => (int) $r['width_cm'],
            'depth_cm' => (int) $r['depth_cm'],
        ];
    }

    /**
     * @template T
     * @param \Closure(): T $fn
     * @return T
     */
    private function transaction(\Closure $fn): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $result = $fn();
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    private function now(): string
    {
        return ($this->clock)()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }
}
