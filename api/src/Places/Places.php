<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 場所のテーブルの読み書き。HTTP のことは知らない。
 * 実物と結線と結線図は、場所を消すと外部キーで一緒に消える。
 *
 * @phpstan-type Row array{id:int, owner_id:int, name:string, item_count:int, updated_at:string, share_token:?string}
 */
final class Places
{
    public const MAX_PER_OWNER = 20;
    public const NAME_MAX = 60;
    /** ログインのときに、場所が 1 つも無い利用者に用意する場所の名前（区切り 9） */
    public const FIRST_NAME = '自宅';

    private const COLUMNS = 'p.id, p.owner_id, p.name, p.updated_at, p.share_token,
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
            if ($this->lockOwnerAndCount($ownerId) >= self::MAX_PER_OWNER) {
                throw new TooManyPlaces('場所の数が上限です');
            }
            return $this->insertWithWholeDiagram($ownerId, $name);
        });
    }

    /**
     * 持ち主の場所が 1 つも無ければ、最初の場所（FIRST_NAME）と、その「全体」の結線図を作る。あれば何もしない。
     * ログインのときに呼ぶ（新しい利用者にも、区切り 8 までに場所を全部消した利用者にも効く）。
     * 利用者の行を押さえてから数えるので、同じ人の同時のログインでも、2 つはできない
     */
    public function ensureFirst(int $ownerId): void
    {
        $this->transaction(function () use ($ownerId): void {
            if ($this->lockOwnerAndCount($ownerId) === 0) {
                $this->insertWithWholeDiagram($ownerId, self::FIRST_NAME);
            }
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

    /**
     * 利用者の行を押さえてから、その人の場所を読み、最後の 1 つでなければ消す（順は、利用者 → 場所。create と同じ）。
     * 同じ人が同時に 2 つの場所を消しても、ここで順に並ぶので、0 個にはならない
     *
     * @return bool 消したか（実物と結線は、外部キーで一緒に消える）。ほかの人の場所・無い場所は消さない（false）
     * @throws LastPlace その人の最後の場所
     */
    public function delete(int $id, int $ownerId): bool
    {
        return $this->transaction(function () use ($id, $ownerId): bool {
            $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
            $st = $this->pdo->prepare('SELECT id FROM places WHERE owner_id = ?');
            $st->execute([$ownerId]);
            $ids = array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
            if (!in_array($id, $ids, true)) {
                return false;
            }
            if (count($ids) === 1) {
                throw new LastPlace('最後の場所です');
            }
            $st = $this->pdo->prepare('DELETE FROM places WHERE id = ? AND owner_id = ?');
            $st->execute([$id, $ownerId]);
            return $st->rowCount() > 0;
        });
    }

    /**
     * 公開リンクの合言葉を、新しく作って書く（前の合言葉は無効になる）。区切り 13。
     * 順は、場所の行の FOR UPDATE → 合言葉の UPDATE（設計書 6.6）
     *
     * @return string|null 新しい合言葉。ほかの人の場所・無い場所は null（何も書かない）
     */
    public function share(int $placeId, int $ownerId): ?string
    {
        return $this->transaction(function () use ($placeId, $ownerId): ?string {
            if ($this->ownedBy($placeId, $ownerId, true) === null) {
                return null;
            }
            $token = ShareToken::make();
            $this->pdo->prepare('UPDATE places SET share_token = ? WHERE id = ? AND owner_id = ?')
                ->execute([$token, $placeId, $ownerId]);
            return $token;
        });
    }

    /**
     * 公開リンクを無効にする（合言葉を消す）。リンクが無くても true。順は share と同じ
     *
     * @return bool その人の場所があったか
     */
    public function unshare(int $placeId, int $ownerId): bool
    {
        return $this->transaction(function () use ($placeId, $ownerId): bool {
            if ($this->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $this->pdo->prepare('UPDATE places SET share_token = NULL WHERE id = ? AND owner_id = ?')
                ->execute([$placeId, $ownerId]);
            return true;
        });
    }

    /**
     * 合言葉の場所（id と名前だけ。持ち主は返さない）。無い・無効にされたものは null。ロックしない。
     * 形の確かめは呼ぶ側（ShareToken::isValid）が先に行う
     *
     * @return array{id:int, name:string}|null
     */
    public function findShared(string $token): ?array
    {
        $st = $this->pdo->prepare('SELECT id, name FROM places WHERE share_token = ?');
        $st->execute([$token]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? ['id' => (int) $r['id'], 'name' => (string) $r['name']] : null;
    }

    /**
     * 持ち主の行を FOR UPDATE で押さえてから、その人の場所の数を読む。同じ人の同時の登録・削除は、ここで順に並ぶ。
     * 呼ぶ側がトランザクションを始め、その最初の文として呼ぶ
     */
    private function lockOwnerAndCount(int $ownerId): int
    {
        $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM places WHERE owner_id = ?');
        $st->execute([$ownerId]);
        return (int) $st->fetchColumn();
    }

    /** 場所を足し、同じトランザクションで「全体」の図を 1 枚作る @return int 新しい場所の id */
    private function insertWithWholeDiagram(int $ownerId, string $name): int
    {
        $now = $this->now();
        $this->pdo->prepare('INSERT INTO places (owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
            ->execute([$ownerId, $name, $now, $now]);
        $id = (int) $this->pdo->lastInsertId();
        $this->pdo->prepare('INSERT INTO diagrams (place_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
            ->execute([$id, Diagrams::DEFAULT_NAME, $now, $now]);
        return $id;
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
            'share_token' => $r['share_token'] === null ? null : (string) $r['share_token'],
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
