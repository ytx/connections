<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 場所のテーブルの読み書き。HTTP のことは知らない。
 * 実物と結線と結線図は、場所を消すと外部キーで一緒に消える。
 *
 * @phpstan-type Row array{id:int, owner_id:int, name:string, item_count:int, updated_at:string}
 */
final class Places
{
    public const MAX_PER_OWNER = 20;
    public const NAME_MAX = 60;

    private const COLUMNS = 'p.id, p.owner_id, p.name, p.updated_at,
        (SELECT COUNT(*) FROM items i WHERE i.place_id = p.id) AS item_count';

    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    /** 持ち主の場所のすべて。作った順 @return list<Row> */
    public function listByOwner(int $ownerId): array
    {
        $st = $this->pdo->prepare('SELECT ' . self::COLUMNS . ' FROM places p WHERE p.owner_id = ? ORDER BY p.id');
        $st->execute([$ownerId]);
        return array_map(self::row(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 自分の場所なら、その行。ほかの人の場所、無い場所は null。
     * 後の Task（実物、結線）が、権限の確認と、場所の行のロックに使う。
     *
     * $forUpdate が true のときは、場所の行を FOR UPDATE で読む。
     * 呼ぶ側がトランザクションを始めてから呼ぶこと（トランザクションの外では、ロックは文の終わりで外れる）。
     *
     * @return Row|null
     */
    public function ownedBy(int $placeId, int $ownerId, bool $forUpdate = false): ?array
    {
        $st = $this->pdo->prepare(
            'SELECT ' . self::COLUMNS . ' FROM places p WHERE p.id = ? AND p.owner_id = ?' . ($forUpdate ? ' FOR UPDATE' : '')
        );
        $st->execute([$placeId, $ownerId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? self::row($r) : null;
    }

    /**
     * 場所と、その「全体」の結線図（Diagrams::DEFAULT_NAME）を作る
     *
     * @return int 新しい場所の id
     * @throws TooManyPlaces 持ち主の場所が、すでに上限の数ある
     */
    public function create(int $ownerId, string $name): int
    {
        return $this->transaction(function () use ($ownerId, $name): int {
            // 持ち主の行をロックしてから数える。同じ人の同時の登録は、ここで順に並ぶ
            $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM places WHERE owner_id = ?');
            $st->execute([$ownerId]);
            if ((int) $st->fetchColumn() >= self::MAX_PER_OWNER) {
                throw new TooManyPlaces('場所の数が上限です');
            }
            $now = $this->now();
            $this->pdo->prepare('INSERT INTO places (owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
                ->execute([$ownerId, $name, $now, $now]);
            $id = (int) $this->pdo->lastInsertId();
            // 場所を作ると、同じトランザクションで「全体」の図が 1 枚できる
            $this->pdo->prepare('INSERT INTO diagrams (place_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
                ->execute([$id, Diagrams::DEFAULT_NAME, $now, $now]);
            return $id;
        });
    }

    /**
     * 持ち主を条件に入れて書き換える（呼ぶ側が確かめを忘れても、ほかの人の行に届かない）
     *
     * @return bool その人の場所があったか
     */
    public function rename(int $id, int $ownerId, string $name): bool
    {
        $st = $this->pdo->prepare('UPDATE places SET name = ?, updated_at = ? WHERE id = ? AND owner_id = ?');
        $st->execute([$name, $this->now(), $id, $ownerId]);
        // 同じ名前・同じ時刻では、変わった行の数が 0 になるので、あるかどうかは別に確かめる
        return $st->rowCount() > 0 || $this->ownedBy($id, $ownerId) !== null;
    }

    /** @return bool 消したか（実物と結線は、外部キーで一緒に消える）。ほかの人の場所は消さない */
    public function delete(int $id, int $ownerId): bool
    {
        $st = $this->pdo->prepare('DELETE FROM places WHERE id = ? AND owner_id = ?');
        $st->execute([$id, $ownerId]);
        return $st->rowCount() > 0;
    }

    /** @param array<string,mixed> $r @return Row */
    private static function row(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'owner_id' => (int) $r['owner_id'],
            'name' => (string) $r['name'],
            'item_count' => (int) $r['item_count'],
            'updated_at' => self::isoTime((string) $r['updated_at']),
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

    /** DB の 'Y-m-d H:i:s'（UTC）を '2026-01-01T00:00:00Z' に */
    private static function isoTime(string $db): string
    {
        return str_replace(' ', 'T', $db) . 'Z';
    }
}
