<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 実物のテーブルの読み書き。HTTP のことは知らない。
 * 実物の持ち主は、場所の持ち主で決まる（items に持ち主の列は無い）。
 * 実物を消すと、その実物の結線は外部キーで一緒に消える。
 *
 * ロックの順の決まり（場所の中のものを書き換えるときは、すべてこの順）：
 *   トランザクションを開く → 最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえる → 実物・結線などの行を読み書きする。
 * 場所の行のロックは、トランザクションの最初の文にする（Connections と同じ）。REPEATABLE READ では、
 * 最初のロックなしの読み取りの時点で見える内容が決まるので、ロックの前に読むと、待っている間の書き込みが見えない。
 * 実物の id しか分からないときは、トランザクションの前に placeIdOf で実物の place_id を読み、トランザクションの最初の文で
 * 場所の行を押さえ、WHERE id = ? AND place_id = ? で読み直す・書き換える（読んだ後に、実物が消えている・別の場所のものに
 * なっていれば、見つからない扱い）。JOIN で場所と実物を一度に書き換えると、
 * 実物 → 場所の順にロックを取り、逆の順の書き込み（位置の保存、実物の追加）とデッドロックになる。
 *
 * @phpstan-type Item array{id:int, definition_id:int, name:?string, x:int, y:int, cable_length_cm:?float, room_id:?int, plan_x_cm:?int, plan_y_cm:?int, rotation:int, height_cm:?float}
 * @phpstan-type Found array{id:int, definition_id:int, name:?string, x:int, y:int, cable_length_cm:?float, room_id:?int, plan_x_cm:?int, plan_y_cm:?int, rotation:int, height_cm:?float, place_id:int, kind:string}
 */
final class Items
{
    public const MAX_PER_PLACE = 300;
    public const TOO_MANY_MESSAGE = '1 つの場所に置ける実物は ' . self::MAX_PER_PLACE . ' 個までです';

    private const COLUMNS = 'i.id, i.definition_id, i.name, i.diagram_x, i.diagram_y, i.cable_length_cm,
        i.room_id, i.plan_x_cm, i.plan_y_cm, i.rotation, i.height_cm';

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     * @param DiagramItems|null $diagramItems 作った実物を結線図に載せるのに使う（同じ PDO のもの）。
     *   無いときに、図を指定して実物を作ると LogicException（図を使わないテストのため、省ける）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Places $places,
        private readonly ?DiagramItems $diagramItems = null,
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
     * $diagramId があれば、同じトランザクションで、その図に同じ位置で載せる（insertInLockedPlace を見る）。
     *
     * @return int 新しい実物の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws \DomainException その人の定義が無い
     * @throws TooManyItems 場所の実物が、すでに上限の数ある
     * @throws InvalidPlacement 図がその場所のものでない・無い（diagram_id の欄。実物は作られない）
     */
    public function create(int $placeId, int $ownerId, int $definitionId, ?string $name, int $x, int $y, ?float $cableLengthCm, ?int $diagramId = null): int
    {
        return $this->transaction(function () use ($placeId, $ownerId, $definitionId, $name, $x, $y, $cableLengthCm, $diagramId): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            return $this->insertInLockedPlace($placeId, $ownerId, $definitionId, $name, $x, $y, $cableLengthCm, $diagramId);
        });
    }

    /**
     * 実物を置く処理のうち、場所の行を押さえた後の部分（定義の確かめ直し、上限の数の確かめ、INSERT）。
     * 呼ぶ側が、トランザクションを開き、Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえてから呼ぶ
     * （結線の API が、ケーブルの実物を作って結線と同じトランザクションに入れるために使う）。
     * 位置は、古い列（items.diagram_x、diagram_y）に書く。$diagramId があれば、同じ位置で、その図にも載せる
     * （図がその場所のものかは DiagramItems::addInLockedPlace が確かめる。誤りなら投げるので、呼ぶ側のトランザクションごと取り消す）。
     *
     * @return int 新しい実物の id
     * @throws \DomainException その人の定義が無い
     * @throws TooManyItems 場所の実物が、すでに上限の数ある
     * @throws InvalidPlacement 図がその場所のものでない・無い（diagram_id の欄）
     */
    public function insertInLockedPlace(int $placeId, int $ownerId, int $definitionId, ?string $name, int $x, int $y, ?float $cableLengthCm, ?int $diagramId = null): int
    {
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
        $id = (int) $this->pdo->lastInsertId();
        if ($diagramId !== null) {
            $diagramItems = $this->diagramItems ?? throw new \LogicException('DiagramItems が渡されていません');
            $diagramItems->addInLockedPlace($diagramId, $placeId, $id, $x, $y);
        }
        return $id;
    }

    /**
     * その定義の実物の数（すべての場所）。ロックなしで読む。
     * 消してよいかの判断に使うなら、同じトランザクションの最初の文で、定義の行を FOR UPDATE で押さえた後に呼ぶ
     * （実物を作る処理は、定義の行を FOR SHARE で押さえるので、そこで順に並ぶ）
     */
    public function countOfDefinition(int $definitionId): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM items WHERE definition_id = ?');
        $st->execute([$definitionId]);
        return (int) $st->fetchColumn();
    }

    /**
     * 実物の場所の id。無ければ null。持ち主は確かめない。
     * トランザクションの外で呼ぶ（実物の id しか分からない書き込みが、トランザクションの前に場所の id を知るため）。
     * 呼ぶ側は、トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
     * その後で、実物がまだその場所のものかを確かめる。
     */
    public function placeIdOf(int $itemId): ?int
    {
        $st = $this->pdo->prepare('SELECT place_id FROM items WHERE id = ?');
        $st->execute([$itemId]);
        $placeId = $st->fetchColumn();
        return $placeId === false ? null : (int) $placeId;
    }

    /**
     * @return bool その人の実物があったか。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、実物がまだその場所のものかを読み直す
     */
    public function update(int $itemId, int $ownerId, ?string $name, ?float $cableLengthCm): bool
    {
        $placeId = $this->placeIdOf($itemId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($itemId, $ownerId, $name, $cableLengthCm, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            // ロックの後の読み。読んだ後に、実物が消えた・別の場所のものになったときは、見つからない扱い
            $st = $this->pdo->prepare('SELECT 1 FROM items WHERE id = ? AND place_id = ?');
            $st->execute([$itemId, $placeId]);
            if ($st->fetchColumn() === false) {
                return false;
            }
            // 同じ内容・同じ時刻では、変わった行の数が 0 になるので、あるかどうかは上の読みで決める
            $this->pdo->prepare('UPDATE items SET name = ?, cable_length_cm = ?, updated_at = ? WHERE id = ? AND place_id = ?')
                ->execute([$name, self::decimal($cableLengthCm), $this->now(), $itemId, $placeId]);
            return true;
        });
    }

    /**
     * @return bool 消したか（結線は外部キーで一緒に消える）。ほかの人の実物は消さない。
     * 場所の id をトランザクションの前に読み、トランザクションの最初の文で場所の行を押さえ、place_id も条件に入れて消す
     */
    public function delete(int $itemId, int $ownerId): bool
    {
        $placeId = $this->placeIdOf($itemId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($itemId, $ownerId, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $st = $this->pdo->prepare('DELETE FROM items WHERE id = ? AND place_id = ?');
            $st->execute([$itemId, $placeId]);
            return $st->rowCount() > 0;
        });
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

    /**
     * 行を Item にする。graph と実物の API の応答は、どちらもここを通る。
     * 部屋に置いていない（room_id が NULL）実物は、位置と高さを null、向きを 0 にする
     * （部屋を消すと、外部キーで room_id だけが NULL になる。古い位置や高さを外へ出さない）
     *
     * @param array<string,mixed> $r
     * @return Item
     */
    private static function item(array $r): array
    {
        $placed = $r['room_id'] !== null;
        return [
            'id' => (int) $r['id'],
            'definition_id' => (int) $r['definition_id'],
            'name' => $r['name'] === null ? null : (string) $r['name'],
            'x' => (int) $r['diagram_x'],
            'y' => (int) $r['diagram_y'],
            'cable_length_cm' => $r['cable_length_cm'] === null ? null : (float) $r['cable_length_cm'],   // DECIMAL は文字列で返る
            // 配置図の位置。置いていない実物は room_id、plan_x_cm、plan_y_cm が null
            'room_id' => $placed ? (int) $r['room_id'] : null,
            'plan_x_cm' => $placed && $r['plan_x_cm'] !== null ? (int) $r['plan_x_cm'] : null,
            'plan_y_cm' => $placed && $r['plan_y_cm'] !== null ? (int) $r['plan_y_cm'] : null,
            'rotation' => $placed ? (int) $r['rotation'] : 0,
            'height_cm' => $placed && $r['height_cm'] !== null ? (float) $r['height_cm'] : null,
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
