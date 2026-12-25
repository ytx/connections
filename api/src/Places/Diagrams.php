<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 結線図のテーブル（diagrams、diagram_items）の読み書き。HTTP のことは知らない。
 * 結線図の持ち主は、場所の持ち主で決まる（diagrams に持ち主の列は無い）。
 * 図が持つのは、名前と「どの実物を、どの位置に載せるか」（diagram_items）だけ。実物と結線は、場所のもの。
 * 図を消すと、外部キーで diagram_items の行が一緒に消える（実物と結線は残る）。実物を消すと、すべての図から消える。
 *
 * ロックの順は Rooms と同じ：トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で図の行を読み書きする。図の id しか分からないときは、トランザクションの前に placeIdOf で場所の id を読み、
 * 場所の行を押さえた後に inLockedPlace で読み直す（読んだ後に消えていれば、見つからない扱い）。
 *
 * @phpstan-type DiagramRow array{id:int, name:string}
 * @phpstan-type DiagramItemRow array{diagram_id:int, item_id:int, x:int, y:int}
 */
final class Diagrams
{
    public const DEFAULT_NAME = '全体';
    public const MAX_PER_PLACE = 20;
    public const NAME_MAX = 60;
    public const TOO_MANY_MESSAGE = '1 つの場所の結線図は ' . self::MAX_PER_PLACE . ' 枚までです';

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

    /** 場所の結線図のすべて。作った順（id の順） @return list<DiagramRow> */
    public function inPlace(int $placeId): array
    {
        $st = $this->pdo->prepare('SELECT id, name FROM diagrams WHERE place_id = ? ORDER BY id');
        $st->execute([$placeId]);
        return array_map(
            static fn (array $r): array => ['id' => (int) $r['id'], 'name' => (string) $r['name']],
            $st->fetchAll(\PDO::FETCH_ASSOC),
        );
    }

    /** 場所の図に載っている行のすべて。diagram_id、item_id の順 @return list<DiagramItemRow> */
    public function itemsInPlace(int $placeId): array
    {
        $st = $this->pdo->prepare(
            'SELECT di.diagram_id, di.item_id, di.x, di.y FROM diagram_items di
             JOIN diagrams d ON d.id = di.diagram_id WHERE d.place_id = ? ORDER BY di.diagram_id, di.item_id'
        );
        $st->execute([$placeId]);
        return array_map(static fn (array $r): array => [
            'diagram_id' => (int) $r['diagram_id'],
            'item_id' => (int) $r['item_id'],
            'x' => (int) $r['x'],
            'y' => (int) $r['y'],
        ], $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 図の場所の id。無ければ null。持ち主は確かめない（呼ぶ側が、場所の id で Places::ownedBy をたどる）。
     * トランザクションの外で、場所の id を知るのに使う。判断に使う読みは、場所の行を押さえた後の inLockedPlace で行う
     */
    public function placeIdOf(int $diagramId): ?int
    {
        $st = $this->pdo->prepare('SELECT place_id FROM diagrams WHERE id = ?');
        $st->execute([$diagramId]);
        $v = $st->fetchColumn();
        return $v === false ? null : (int) $v;
    }

    /**
     * 場所の行を押さえた後に、図がまだその場所のものかを読み直す。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ
     */
    public function inLockedPlace(int $diagramId, int $placeId): bool
    {
        $st = $this->pdo->prepare('SELECT 1 FROM diagrams WHERE id = ? AND place_id = ?');
        $st->execute([$diagramId, $placeId]);
        return $st->fetchColumn() !== false;
    }

    /**
     * 図を作る。場所の行を押さえてから数える（同じ場所への同時の追加は、ここで順に並ぶ）
     *
     * @return int 新しい図の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws TooManyDiagrams 場所の図が、すでに上限の数ある
     */
    public function create(int $placeId, int $ownerId, string $name): int
    {
        return $this->transaction(function () use ($placeId, $ownerId, $name): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM diagrams WHERE place_id = ?');
            $st->execute([$placeId]);
            if ((int) $st->fetchColumn() >= self::MAX_PER_PLACE) {
                throw new TooManyDiagrams('結線図の数が上限です');
            }
            $now = $this->now();
            $this->pdo->prepare('INSERT INTO diagrams (place_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
                ->execute([$placeId, $name, $now, $now]);
            return (int) $this->pdo->lastInsertId();
        });
    }

    /**
     * 図の名前を変える。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、図がまだその場所のものかを読み直す
     *
     * @return bool その人の図があったか
     */
    public function rename(int $diagramId, int $ownerId, string $name): bool
    {
        $placeId = $this->placeIdOf($diagramId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($diagramId, $ownerId, $name, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null || !$this->inLockedPlace($diagramId, $placeId)) {
                return false;
            }
            // 同じ内容・同じ時刻では、変わった行の数が 0 になるので、あるかどうかは上の読みで決める
            $this->pdo->prepare('UPDATE diagrams SET name = ?, updated_at = ? WHERE id = ? AND place_id = ?')
                ->execute([$name, $this->now(), $diagramId, $placeId]);
            return true;
        });
    }

    /**
     * 図を消す（diagram_items の行は外部キーで消える。実物と結線は残る）。ほかの人の図は消さない。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、place_id も条件に入れて消す
     *
     * @return bool 消したか
     */
    public function delete(int $diagramId, int $ownerId): bool
    {
        $placeId = $this->placeIdOf($diagramId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($diagramId, $ownerId, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $st = $this->pdo->prepare('DELETE FROM diagrams WHERE id = ? AND place_id = ?');
            $st->execute([$diagramId, $placeId]);
            return $st->rowCount() > 0;
        });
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
