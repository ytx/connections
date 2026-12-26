<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 結線図に実物を載せる・外す、図ごとの位置の保存（diagram_items の読み書き）。HTTP のことは知らない。
 * 図に載せても、外しても、位置を変えても、実物の行（updated_at）と図の行（updated_at）は変えない。
 *
 * ロックの順は Placement::layout と同じ：トランザクションの前に Diagrams::placeIdOf で場所の id を読み、
 * トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で、図がまだその場所のものかを Diagrams::inLockedPlace で読み直す（読んだ後に消えていれば、見つからない扱い）。
 * 実物がその場所のもの・その図に載っているかは、ロックの後に、件数で確かめる。1 つでも誤りなら、何も書き換えない。
 */
final class DiagramItems
{
    public const NOT_IN_PLACE_MESSAGE = 'この場所に無い実物があります。読み込み直してください';
    public const NOT_ON_MESSAGE = 'この図に載っていない実物があります。読み込み直してください';
    /**
     * ケーブルを定義から替えたとき、替わりのケーブルを、元のケーブルの位置から、x、y ともに、これだけずらして載せる。
     * 元のケーブルは図に残る（結線が 0 の箱になる）ので、同じ位置だと、片側だけつながった替わりの箱が、元の箱の下に隠れる
     */
    public const SWAP_OFFSET = 40;

    /**
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     * @param Diagrams $diagrams 図の場所の id の読みと、ロックの後の読み直しに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Places $places,
        private readonly Diagrams $diagrams,
    ) {
    }

    /**
     * 実物を図に載せる。すでに載っているものは、位置を変えずにそのまま（誤りにしない）。
     *
     * @param list<array{id:int, x:int, y:int}> $items id は重ならないこと（DiagramItemInput::items が確かめる）
     * @throws \OutOfBoundsException その人の図が無い
     * @throws InvalidPlacement その場所の実物でない id がある（items の欄）
     */
    public function add(int $diagramId, int $ownerId, array $items): void
    {
        $this->inLockedDiagram($diagramId, $ownerId, function (int $placeId) use ($diagramId, $items): void {
            $ids = array_column($items, 'id');
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM items WHERE place_id = ? AND id IN (' . self::marks($ids) . ')');
            $st->execute([$placeId, ...$ids]);
            if ((int) $st->fetchColumn() !== count($ids)) {
                throw new InvalidPlacement('items', self::NOT_IN_PLACE_MESSAGE);
            }
            $params = [];
            foreach ($items as $it) {
                array_push($params, $diagramId, $it['id'], $it['x'], $it['y']);
            }
            // すでにある行は、位置を変えない
            $this->pdo->prepare(
                'INSERT INTO diagram_items (diagram_id, item_id, x, y) VALUES '
                . implode(', ', array_fill(0, count($items), '(?, ?, ?, ?)'))
                . ' ON DUPLICATE KEY UPDATE diagram_id = diagram_id'
            )->execute($params);
        });
    }

    /**
     * 実物を図から外す（実物、結線、部屋と配置図での位置は残る）
     *
     * @return bool その人の図に、その実物が載っていたか
     */
    public function remove(int $diagramId, int $ownerId, int $itemId): bool
    {
        try {
            return $this->inLockedDiagram($diagramId, $ownerId, function () use ($diagramId, $itemId): bool {
                $st = $this->pdo->prepare('DELETE FROM diagram_items WHERE diagram_id = ? AND item_id = ?');
                $st->execute([$diagramId, $itemId]);
                return $st->rowCount() > 0;
            });
        } catch (\OutOfBoundsException) {
            return false;
        }
    }

    /**
     * 図の中の位置をまとめて保存する。その図に載っている実物だけ
     *
     * @param list<array{id:int, x:int, y:int}> $items id は重ならないこと（DiagramItemInput::items が確かめる）
     * @throws \OutOfBoundsException その人の図が無い
     * @throws InvalidPlacement その図に載っていない id がある（items の欄）
     */
    public function layout(int $diagramId, int $ownerId, array $items): void
    {
        $this->inLockedDiagram($diagramId, $ownerId, function () use ($diagramId, $items): void {
            $ids = array_column($items, 'id');
            $in = self::marks($ids);
            $st = $this->pdo->prepare("SELECT COUNT(*) FROM diagram_items WHERE diagram_id = ? AND item_id IN ($in)");
            $st->execute([$diagramId, ...$ids]);
            if ((int) $st->fetchColumn() !== count($ids)) {
                throw new InvalidPlacement('items', self::NOT_ON_MESSAGE);
            }
            $when = implode(' ', array_fill(0, count($items), 'WHEN ? THEN ?'));
            $params = [];
            foreach (['x', 'y'] as $axis) {
                foreach ($items as $it) {
                    array_push($params, $it['id'], $it[$axis]);
                }
            }
            $this->pdo->prepare(
                "UPDATE diagram_items SET x = CASE item_id $when END, y = CASE item_id $when END WHERE diagram_id = ? AND item_id IN ($in)"
            )->execute([...$params, $diagramId, ...$ids]);
        });
    }

    /**
     * 図が、その場所のものか（場所の行を押さえた後の読み直し。Diagrams::inLockedPlace と同じ）。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ
     */
    public function diagramInLockedPlace(int $diagramId, int $placeId): bool
    {
        return $this->diagrams->inLockedPlace($diagramId, $placeId);
    }

    /**
     * 図の場所の id（Diagrams::placeIdOf と同じ。ロックなしの読み。無ければ null）。
     * トランザクションの外での、先の確かめに使う。判断の最後は、場所の行を押さえた後の diagramInLockedPlace で行う
     */
    public function placeIdOfDiagram(int $diagramId): ?int
    {
        return $this->diagrams->placeIdOf($diagramId);
    }

    /**
     * 作ったばかりの実物を、図に載せる（実物を作る API、ケーブルをはさむ API が、同じトランザクションの中で使う）。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ
     *
     * @throws InvalidPlacement 図がその場所のものでない・無い（diagram_id の欄）。呼ぶ側のトランザクションを取り消すこと
     */
    public function addInLockedPlace(int $diagramId, int $placeId, int $itemId, int $x, int $y): void
    {
        if (!$this->diagrams->inLockedPlace($diagramId, $placeId)) {
            throw new InvalidPlacement('diagram_id', ItemInput::DIAGRAM_MESSAGE);
        }
        $this->pdo->prepare(
            'INSERT INTO diagram_items (diagram_id, item_id, x, y) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE diagram_id = diagram_id'
        )->execute([$diagramId, $itemId, $x, $y]);
    }

    /**
     * 実物 $fromItemId が載っている図の全部に、実物 $toItemId を、位置を SWAP_OFFSET だけずらして載せる
     * （ケーブルを定義から替えたとき。座標は ItemInput::MAX_COORD を越えない）。$fromItemId がどの図にも載っていなければ、何もしない。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ。
     * 2 つの実物は、同じ場所のものであること（図に載っている行は、載せたときに同じ場所の実物だと確かめてある）。
     * 元の行は、ロックなしで読む（場所の行のロックの後なので、最新の内容。ロックして読むと、すき間のロックが、ほかの場所の書き込みと絡む）
     */
    public function copyInLockedPlace(int $fromItemId, int $toItemId): void
    {
        $st = $this->pdo->prepare('SELECT diagram_id, x, y FROM diagram_items WHERE item_id = ? ORDER BY diagram_id');
        $st->execute([$fromItemId]);
        $rows = $st->fetchAll(\PDO::FETCH_ASSOC);
        if ($rows === []) {
            return;
        }
        $shift = static fn (mixed $v): int => min((int) $v + self::SWAP_OFFSET, ItemInput::MAX_COORD);
        $params = [];
        foreach ($rows as $r) {
            array_push($params, (int) $r['diagram_id'], $toItemId, $shift($r['x']), $shift($r['y']));
        }
        $this->pdo->prepare(
            'INSERT INTO diagram_items (diagram_id, item_id, x, y) VALUES ' . implode(', ', array_fill(0, count($rows), '(?, ?, ?, ?)'))
        )->execute($params);
    }

    /**
     * 図の場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、図を読み直してから $fn を呼ぶ
     *
     * @template T
     * @param \Closure(int $placeId): T $fn
     * @return T
     * @throws \OutOfBoundsException その人の図が無い
     */
    private function inLockedDiagram(int $diagramId, int $ownerId, \Closure $fn): mixed
    {
        $placeId = $this->diagrams->placeIdOf($diagramId) ?? throw new \OutOfBoundsException('図がありません');
        $this->pdo->beginTransaction();
        try {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null || !$this->diagrams->inLockedPlace($diagramId, $placeId)) {
                throw new \OutOfBoundsException('図がありません');
            }
            $result = $fn($placeId);
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /** @param list<int> $ids */
    private static function marks(array $ids): string
    {
        return implode(', ', array_fill(0, count($ids), '?'));
    }
}
