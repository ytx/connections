<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 家具のテーブルの読み書き。HTTP のことは知らない。
 * 家具の持ち主は、部屋 → 場所 → 持ち主、とたどって決まる（furniture に持ち主や場所の列は無い）。
 *
 * ロックの順は Rooms と同じ：トランザクションの前に、find（または Rooms::find）で場所の id を読み、
 * トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で家具・部屋を読み直す（読んだ後に消えていれば、見つからない扱い）。数とはみ出しの判断も、ロックの後に読む。
 *
 * @phpstan-type FurnitureRow array{id:int, room_id:int, place_id:int, name:string, x_cm:int, y_cm:int, width_cm:int, depth_cm:int}
 */
final class Furniture
{
    public const MAX_PER_ROOM = 100;
    public const NAME_MAX = 60;
    public const TOO_MANY_MESSAGE = '1 つの部屋の家具は ' . self::MAX_PER_ROOM . ' 個までです';
    public const OUTSIDE_MESSAGE = '部屋の外に出ます';

    private const COLUMNS = 'f.id, f.room_id, r.place_id, f.name, f.x_cm, f.y_cm, f.width_cm, f.depth_cm';

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     * @param Rooms $rooms 部屋の読み直しに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Places $places,
        private readonly Rooms $rooms,
    ) {
    }

    /**
     * 家具の長方形（左上 x, y、幅 w、奥行き d）が、部屋（幅 roomW、奥行き roomD）の中に収まるか。壁にちょうど付くのは収まる
     */
    public static function fits(int $x, int $y, int $w, int $d, int $roomW, int $roomD): bool
    {
        return $x >= 0 && $y >= 0 && $x + $w <= $roomW && $y + $d <= $roomD;
    }

    /** 場所の全部の部屋の家具。id の順 @return list<FurnitureRow> */
    public function inPlace(int $placeId): array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM furniture f JOIN rooms r ON r.id = f.room_id WHERE r.place_id = ? ORDER BY f.id');
        $st->execute([$placeId]);
        return array_map(self::row(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 家具と、その部屋・場所の id。無ければ null。持ち主は確かめない（呼ぶ側が、場所の id で Places::ownedBy をたどる）。
     * トランザクションの外で、場所の id を知るのに使う
     *
     * @return FurnitureRow|null
     */
    public function find(int $furnitureId): ?array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM furniture f JOIN rooms r ON r.id = f.room_id WHERE f.id = ?');
        $st->execute([$furnitureId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? self::row($r) : null;
    }

    /**
     * 場所の行を押さえた後に、家具を読み直す。その場所の家具でなければ（消えた、別の場所のもの）null
     *
     * @return FurnitureRow|null
     */
    public function inLockedPlace(int $furnitureId, int $placeId): ?array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM furniture f JOIN rooms r ON r.id = f.room_id WHERE f.id = ? AND r.place_id = ?');
        $st->execute([$furnitureId, $placeId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? self::row($r) : null;
    }

    /**
     * 家具を部屋に置く。部屋の場所の id をトランザクションの前に読み、場所の行を押さえてから、部屋を読み直し、数とはみ出しを確かめる
     *
     * @return int 新しい家具の id
     * @throws \OutOfBoundsException その人の部屋が無い
     * @throws TooManyFurniture 部屋の家具が、すでに上限の数ある
     * @throws OutOfRoom 部屋からはみ出す（横にはみ出せば x_cm、縦だけなら y_cm の欄）
     */
    public function create(int $roomId, int $ownerId, string $name, int $x, int $y, int $w, int $d): int
    {
        $placeId = $this->rooms->find($roomId)['place_id'] ?? throw new \OutOfBoundsException('部屋がありません');
        return $this->transaction(function () use ($roomId, $ownerId, $name, $x, $y, $w, $d, $placeId): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            $room = $this->rooms->inLockedPlace($roomId, $placeId) ?? throw new \OutOfBoundsException('部屋がありません');
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM furniture WHERE room_id = ?');
            $st->execute([$roomId]);
            if ((int) $st->fetchColumn() >= self::MAX_PER_ROOM) {
                throw new TooManyFurniture('家具の数が上限です');
            }
            if (!self::fits($x, $y, $w, $d, $room['width_cm'], $room['depth_cm'])) {
                // 横（x の向き）にはみ出すなら x_cm、縦だけなら y_cm
                throw new OutOfRoom($x < 0 || $x + $w > $room['width_cm'] ? 'x_cm' : 'y_cm', self::OUTSIDE_MESSAGE);
            }
            $now = $this->now();
            $this->pdo->prepare('INSERT INTO furniture (room_id, name, x_cm, y_cm, width_cm, depth_cm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$roomId, $name, $x, $y, $w, $d, $now, $now]);
            return (int) $this->pdo->lastInsertId();
        });
    }

    /**
     * 家具の名前と大きさを変える（位置は変えない）
     *
     * @return bool その人の家具があったか
     * @throws OutOfRoom 部屋からはみ出す（右にはみ出せば width_cm、下だけなら depth_cm の欄）
     */
    public function update(int $furnitureId, int $ownerId, string $name, int $w, int $d): bool
    {
        $placeId = $this->find($furnitureId)['place_id'] ?? null;
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($furnitureId, $ownerId, $name, $w, $d, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $f = $this->inLockedPlace($furnitureId, $placeId);
            $room = $f === null ? null : $this->rooms->inLockedPlace($f['room_id'], $placeId);
            if ($f === null || $room === null) {
                return false;
            }
            if (!self::fits($f['x_cm'], $f['y_cm'], $w, $d, $room['width_cm'], $room['depth_cm'])) {
                throw new OutOfRoom($f['x_cm'] + $w > $room['width_cm'] ? 'width_cm' : 'depth_cm', self::OUTSIDE_MESSAGE);
            }
            $this->pdo->prepare('UPDATE furniture SET name = ?, width_cm = ?, depth_cm = ?, updated_at = ? WHERE id = ?')
                ->execute([$name, $w, $d, $this->now(), $furnitureId]);
            return true;
        });
    }

    /**
     * 家具を消す（上の実物は動かない）
     *
     * @return bool 消したか
     */
    public function delete(int $furnitureId, int $ownerId): bool
    {
        $placeId = $this->find($furnitureId)['place_id'] ?? null;
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($furnitureId, $ownerId, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null || $this->inLockedPlace($furnitureId, $placeId) === null) {
                return false;
            }
            $this->pdo->prepare('DELETE FROM furniture WHERE id = ?')->execute([$furnitureId]);
            return true;
        });
    }

    /** @param array<string,mixed> $r @return FurnitureRow */
    private static function row(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'room_id' => (int) $r['room_id'],
            'place_id' => (int) $r['place_id'],
            'name' => (string) $r['name'],
            'x_cm' => (int) $r['x_cm'],
            'y_cm' => (int) $r['y_cm'],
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
