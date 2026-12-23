<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 実物のテーブルの読み書き。HTTP のことは知らない。
 * 実物の持ち主は、場所の持ち主で決まる（items に持ち主の列は無い）。書き換えは、場所の持ち主を条件に入れる。
 * 実物を消すと、その実物の結線は外部キーで一緒に消える。
 *
 * @phpstan-type Item array{id:int, definition_id:int, name:?string, x:int, y:int, cable_length_cm:?float}
 * @phpstan-type Found array{id:int, definition_id:int, name:?string, x:int, y:int, cable_length_cm:?float, place_id:int, kind:string}
 */
final class Items
{
    public const MAX_PER_PLACE = 300;

    private const COLUMNS = 'i.id, i.definition_id, i.name, i.diagram_x, i.diagram_y, i.cable_length_cm';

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

    /** 場所の実物のすべて。置いた順（id の順） @return list<Item> */
    public function inPlace(int $placeId): array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM items i WHERE i.place_id = ? ORDER BY i.id');
        $st->execute([$placeId]);
        return array_map(self::item(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 実物と、その場所の id、定義の種類。無ければ null。
     * 持ち主は確かめない（呼ぶ側が、場所の id で Places::ownedBy をたどる）
     *
     * @return Found|null
     */
    public function find(int $itemId): ?array
    {
        $st = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ', i.place_id, d.kind FROM items i JOIN definitions d ON d.id = i.definition_id WHERE i.id = ?'
        );
        $st->execute([$itemId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        if (!is_array($r)) {
            return null;
        }
        return self::item($r) + ['place_id' => (int) $r['place_id'], 'kind' => (string) $r['kind']];
    }

    /**
     * 実物を置く。場所の行をロックしてから数える（同じ場所への同時の追加は、ここで順に並ぶ）。
     * 定義は、ロックの中で、まだ持ち主のものかを確かめ直す（確かめた後に消された定義を指さない）。
     *
     * @return int 新しい実物の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws \DomainException その人の定義が無い
     * @throws TooManyItems 場所の実物が、すでに上限の数ある
     */
    public function create(int $placeId, int $ownerId, int $definitionId, ?string $name, int $x, int $y, ?float $cableLengthCm): int
    {
        return $this->transaction(function () use ($placeId, $ownerId, $definitionId, $name, $x, $y, $cableLengthCm): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            $st = $this->pdo->prepare('SELECT 1 FROM definitions WHERE id = ? AND owner_id = ? FOR SHARE');
            $st->execute([$definitionId, $ownerId]);
            if ($st->fetchColumn() === false) {
                throw new \DomainException('定義がありません');
            }
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM items WHERE place_id = ?');
            $st->execute([$placeId]);
            if ((int) $st->fetchColumn() >= self::MAX_PER_PLACE) {
                throw new TooManyItems('実物の数が上限です');
            }
            $now = $this->now();
            $this->pdo->prepare(
                'INSERT INTO items (place_id, definition_id, name, diagram_x, diagram_y, cable_length_cm, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([$placeId, $definitionId, $name, $x, $y, self::decimal($cableLengthCm), $now, $now]);
            return (int) $this->pdo->lastInsertId();
        });
    }

    /** @return bool その人の実物があったか */
    public function update(int $itemId, int $ownerId, ?string $name, ?float $cableLengthCm): bool
    {
        $st = $this->pdo->prepare(
            'UPDATE items i JOIN places p ON p.id = i.place_id SET i.name = ?, i.cable_length_cm = ?, i.updated_at = ?
             WHERE i.id = ? AND p.owner_id = ?'
        );
        $st->execute([$name, self::decimal($cableLengthCm), $this->now(), $itemId, $ownerId]);
        // 同じ内容・同じ時刻では、変わった行の数が 0 になるので、あるかどうかは別に確かめる
        return $st->rowCount() > 0 || $this->ownedBy($itemId, $ownerId);
    }

    /** @return bool 消したか（結線は外部キーで一緒に消える）。ほかの人の実物は消さない */
    public function delete(int $itemId, int $ownerId): bool
    {
        $st = $this->pdo->prepare('DELETE i FROM items i JOIN places p ON p.id = i.place_id WHERE i.id = ? AND p.owner_id = ?');
        $st->execute([$itemId, $ownerId]);
        return $st->rowCount() > 0;
    }

    /**
     * 図の位置をまとめて保存する。場所の行をロックし、1 つのトランザクションで、1 回の UPDATE で書く。
     * 1 つでも、この場所の実物でない id があれば、何も書き換えない。
     * 位置は内容ではないので、updated_at は変えない。
     *
     * @param list<array{id:int, x:int, y:int}> $positions id は重ならないこと（ItemInput::layout が確かめる）
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws \DomainException この場所の実物でない id がある
     */
    public function layout(int $placeId, int $ownerId, array $positions): void
    {
        $this->transaction(function () use ($placeId, $ownerId, $positions): void {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            $ids = array_column($positions, 'id');
            $in = implode(', ', array_fill(0, count($ids), '?'));
            $st = $this->pdo->prepare("SELECT id FROM items WHERE place_id = ? AND id IN ($in) FOR UPDATE");
            $st->execute([$placeId, ...$ids]);
            if (count($st->fetchAll(\PDO::FETCH_COLUMN)) !== count($ids)) {
                throw new \DomainException('この場所の実物でないものがあります');
            }
            $cases = implode(' ', array_fill(0, count($ids), 'WHEN ? THEN ?'));
            $params = [];
            foreach (['x', 'y'] as $axis) {
                foreach ($positions as $p) {
                    $params[] = $p['id'];
                    $params[] = $p[$axis];
                }
            }
            $this->pdo->prepare(
                "UPDATE items SET diagram_x = CASE id $cases END, diagram_y = CASE id $cases END WHERE place_id = ? AND id IN ($in)"
            )->execute([...$params, $placeId, ...$ids]);
        });
    }

    private function ownedBy(int $itemId, int $ownerId): bool
    {
        $st = $this->pdo->prepare('SELECT 1 FROM items i JOIN places p ON p.id = i.place_id WHERE i.id = ? AND p.owner_id = ?');
        $st->execute([$itemId, $ownerId]);
        return $st->fetchColumn() !== false;
    }

    /** @param array<string,mixed> $r @return Item */
    private static function item(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'definition_id' => (int) $r['definition_id'],
            'name' => $r['name'] === null ? null : (string) $r['name'],
            'x' => (int) $r['diagram_x'],
            'y' => (int) $r['diagram_y'],
            'cable_length_cm' => $r['cable_length_cm'] === null ? null : (float) $r['cable_length_cm'],   // DECIMAL は文字列で返る
        ];
    }

    /** DECIMAL(5,1) に渡す値。float の表し方（serialize_precision）に頼らない */
    private static function decimal(?float $v): ?string
    {
        return $v === null ? null : number_format($v, 1, '.', '');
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
