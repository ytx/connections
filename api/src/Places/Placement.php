<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 配置図の書き込み：実物を部屋に置く・外す、部屋の中の位置（家具と実物）をまとめて保存する。HTTP のことは知らない。
 *
 * ロックの順は、ほかの場所の中の書き込みと同じ：トランザクションの前に場所の id を読み（実物なら Items::placeIdOf、
 * 部屋なら Rooms::find）、トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で実物・部屋・家具を読み直す（読んだ後に消えた・別の場所のものになっていれば、見つからない扱い）。
 * 実物の定義の種類は、場所の行の後に、定義の行を FOR SHARE で読む（Items::insertInLockedPlace と同じ順）。
 * 位置・向き・高さは内容ではないので、updated_at は変えない（Items::layout と同じ）。
 */
final class Placement
{
    public const CABLE_MESSAGE = 'ケーブルは置けません';
    /** 配置図から実物を作るとき、ケーブルの定義を選んだ（definition_id の欄） */
    public const CABLE_DEFINITION_MESSAGE = 'ケーブルは、部屋には置けません';
    public const FURNITURE_NOT_IN_ROOM_MESSAGE = 'この部屋に無い家具があります。読み込み直してください';
    public const ITEMS_NOT_IN_ROOM_MESSAGE = 'この部屋に置いていない実物があります。読み込み直してください';

    /**
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     * @param Items $items 実物の場所の id を、トランザクションの前に読むのと、配置図から実物を作るのに使う（同じ PDO のもの）
     * @param Rooms $rooms 部屋の読み直しに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Places $places,
        private readonly Items $items,
        private readonly Rooms $rooms,
    ) {
    }

    /** 実物の中心 (x, y) が、部屋（幅 roomW、奥行き roomD）の中にあるか。壁の上（0 や幅ちょうど）は中 */
    public static function centerFits(int $x, int $y, int $roomW, int $roomD): bool
    {
        return $x >= 0 && $y >= 0 && $x <= $roomW && $y <= $roomD;
    }

    /**
     * 実物を部屋に置く・置き直す・向きや高さを変える（$spot）、または部屋から外す（$spot が null。位置と高さも消し、向きは 0）
     *
     * @param array{room_id:int, x_cm:int, y_cm:int, rotation:int, height_cm:?float}|null $spot
     * @return bool その人の実物があったか
     * @throws InvalidPlacement 部屋が実物と同じ場所のものでない・無い、ケーブルの実物（room_id の欄）
     * @throws OutOfRoom 中心が部屋の外（横に外れれば x_cm、縦だけなら y_cm の欄）
     */
    public function place(int $itemId, int $ownerId, ?array $spot): bool
    {
        $placeId = $this->items->placeIdOf($itemId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($itemId, $ownerId, $spot, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            // ロックの後の読み。読んだ後に、実物が消えた・別の場所のものになったときは、見つからない扱い
            $st = $this->pdo->prepare('SELECT definition_id FROM items WHERE id = ? AND place_id = ?');
            $st->execute([$itemId, $placeId]);
            $definitionId = $st->fetchColumn();
            if ($definitionId === false) {
                return false;
            }
            if ($spot === null) {
                $this->pdo->prepare('UPDATE items SET room_id = NULL, plan_x_cm = NULL, plan_y_cm = NULL, rotation = 0, height_cm = NULL WHERE id = ? AND place_id = ?')
                    ->execute([$itemId, $placeId]);
                return true;
            }
            $st = $this->pdo->prepare('SELECT kind FROM definitions WHERE id = ? FOR SHARE');
            $st->execute([(int) $definitionId]);
            if ($st->fetchColumn() === 'cable') {
                throw new InvalidPlacement('room_id', self::CABLE_MESSAGE);
            }
            $this->placeInLockedPlace($itemId, $placeId, $spot);
            return true;
        });
    }

    /**
     * 配置図から実物を作る：実物を置き、同じトランザクションで、部屋 $spot に置く。どの結線図にも載せない（区切り 9）。
     * 確かめる順は、場所の行のロック → 定義（自分のものか、ケーブルでないか。FOR SHARE）→ 実物の数（Items::insertInLockedPlace）
     * → 部屋 → 位置。部屋と位置の検査は、place と同じ処理（placeInLockedPlace）。どこかで断れば、実物も作らない
     *
     * @param array{room_id:int, x_cm:int, y_cm:int, rotation:int, height_cm:?float} $spot
     * @return int 新しい実物の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws \DomainException その人の定義が無い
     * @throws TooManyItems 場所の実物が、すでに上限の数ある
     * @throws InvalidPlacement ケーブルの定義（definition_id の欄）、部屋がその場所のものでない・無い（room_id の欄）
     * @throws OutOfRoom 中心が部屋の外（x_cm か y_cm の欄）
     */
    public function create(int $placeId, int $ownerId, int $definitionId, ?string $name, array $spot): int
    {
        return $this->transaction(function () use ($placeId, $ownerId, $definitionId, $name, $spot): int {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            // ロックの後に、定義の種類を読み直す（実物の無い定義は、確かめた後にケーブルへ変えられうる）
            $st = $this->pdo->prepare('SELECT kind FROM definitions WHERE id = ? AND owner_id = ? FOR SHARE');
            $st->execute([$definitionId, $ownerId]);
            $kind = $st->fetchColumn();
            if ($kind === false) {
                throw new \DomainException('定義がありません');
            }
            if ($kind === 'cable') {
                throw new InvalidPlacement('definition_id', self::CABLE_DEFINITION_MESSAGE);
            }
            // ケーブルでないので、長さは持たない（ItemInput::cableLength と同じ）
            $id = $this->items->insertInLockedPlace($placeId, $ownerId, $definitionId, $name, null);
            $this->placeInLockedPlace($id, $placeId, $spot);
            return $id;
        });
    }

    /**
     * 実物を部屋に置く処理のうち、場所の行を押さえ、実物がケーブルでないと確かめた後の部分（部屋の読み直し、位置の検査、書き込み）。
     * place と create が使う（判定を 1 か所に持つ）
     *
     * @param array{room_id:int, x_cm:int, y_cm:int, rotation:int, height_cm:?float} $spot
     * @throws InvalidPlacement 部屋がその場所のものでない・無い（room_id の欄）
     * @throws OutOfRoom 中心が部屋の外（横に外れれば x_cm、縦だけなら y_cm の欄）
     */
    private function placeInLockedPlace(int $itemId, int $placeId, array $spot): void
    {
        $room = $this->rooms->inLockedPlace($spot['room_id'], $placeId)
            ?? throw new InvalidPlacement('room_id', PlacementInput::ROOM_MESSAGE);
        if (!self::centerFits($spot['x_cm'], $spot['y_cm'], $room['width_cm'], $room['depth_cm'])) {
            // 横（x の向き）に外れるなら x_cm、縦だけなら y_cm
            $field = $spot['x_cm'] < 0 || $spot['x_cm'] > $room['width_cm'] ? 'x_cm' : 'y_cm';
            throw new OutOfRoom($field, Furniture::OUTSIDE_MESSAGE);
        }
        $height = $spot['height_cm'] === null ? null : number_format($spot['height_cm'], 1, '.', '');
        $this->pdo->prepare('UPDATE items SET room_id = ?, plan_x_cm = ?, plan_y_cm = ?, rotation = ?, height_cm = ? WHERE id = ? AND place_id = ?')
            ->execute([$room['id'], $spot['x_cm'], $spot['y_cm'], $spot['rotation'], $height, $itemId, $placeId]);
    }

    /**
     * 部屋の中の位置（家具の左上、実物の中心）をまとめて保存する。1 つでも誤りがあれば、何も書き換えない。
     * 家具はその部屋の家具、実物はその部屋に置かれた実物だけ。id は、それぞれの並びの中で重ならないこと（PlacementInput::layout が確かめる）。
     * 家具を回すときは、家具の行の width_cm・depth_cm（大きさも変える。はみ出しは新しい大きさで確かめる）と、
     * 実物の行の rotation（向きも変える）が付く。付いていない行は、大きさ・向きを変えない
     *
     * @param list<array{id:int, x_cm:int, y_cm:int, width_cm?:int, depth_cm?:int}> $furniture
     * @param list<array{id:int, x_cm:int, y_cm:int, rotation?:int}> $items
     * @return bool その人の部屋があったか
     * @throws InvalidPlacement その部屋の家具・その部屋に置かれた実物でない id がある（furniture、items の欄）
     * @throws OutOfRoom 家具の長方形・実物の中心が部屋の外に出る（furniture、items の欄）
     */
    public function layout(int $roomId, int $ownerId, array $furniture, array $items): bool
    {
        $placeId = $this->rooms->find($roomId)['place_id'] ?? null;
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($roomId, $ownerId, $furniture, $items, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $room = $this->rooms->inLockedPlace($roomId, $placeId);
            if ($room === null) {
                return false;
            }
            if ($furniture !== []) {
                $ids = array_column($furniture, 'id');
                $st = $this->pdo->prepare('SELECT id, width_cm, depth_cm FROM furniture WHERE room_id = ? AND id IN (' . self::marks($ids) . ')');
                $st->execute([$roomId, ...$ids]);
                $sizes = [];
                foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
                    $sizes[(int) $r['id']] = [(int) $r['width_cm'], (int) $r['depth_cm']];
                }
                if (count($sizes) !== count($ids)) {
                    throw new InvalidPlacement('furniture', self::FURNITURE_NOT_IN_ROOM_MESSAGE);
                }
                foreach ($furniture as $f) {
                    [$w, $d] = isset($f['width_cm'], $f['depth_cm']) ? [$f['width_cm'], $f['depth_cm']] : $sizes[$f['id']];
                    if (!Furniture::fits($f['x_cm'], $f['y_cm'], $w, $d, $room['width_cm'], $room['depth_cm'])) {
                        throw new OutOfRoom('furniture', Furniture::OUTSIDE_MESSAGE);
                    }
                }
            }
            if ($items !== []) {
                $ids = array_column($items, 'id');
                $st = $this->pdo->prepare('SELECT id FROM items WHERE place_id = ? AND room_id = ? AND id IN (' . self::marks($ids) . ')');
                $st->execute([$placeId, $roomId, ...$ids]);
                if (count($st->fetchAll(\PDO::FETCH_COLUMN)) !== count($ids)) {
                    throw new InvalidPlacement('items', self::ITEMS_NOT_IN_ROOM_MESSAGE);
                }
                foreach ($items as $it) {
                    if (!self::centerFits($it['x_cm'], $it['y_cm'], $room['width_cm'], $room['depth_cm'])) {
                        throw new OutOfRoom('items', Furniture::OUTSIDE_MESSAGE);
                    }
                }
            }
            if ($furniture !== []) {
                [$sets, $params, $ids] = self::cases($furniture, ['x_cm' => 'x_cm', 'y_cm' => 'y_cm', 'width_cm' => 'width_cm', 'depth_cm' => 'depth_cm']);
                $this->pdo->prepare("UPDATE furniture SET $sets WHERE room_id = ? AND id IN (" . self::marks($ids) . ')')
                    ->execute([...$params, $roomId, ...$ids]);
            }
            if ($items !== []) {
                [$sets, $params, $ids] = self::cases($items, ['plan_x_cm' => 'x_cm', 'plan_y_cm' => 'y_cm', 'rotation' => 'rotation']);
                $this->pdo->prepare("UPDATE items SET $sets WHERE place_id = ? AND room_id = ? AND id IN (" . self::marks($ids) . ')')
                    ->execute([...$params, $placeId, $roomId, ...$ids]);
            }
            return true;
        });
    }

    /**
     * 1 回の UPDATE で、行ごとに違う値を入れるための SET 句（列 = CASE id WHEN ? THEN ? … ELSE 列 END）と、その値。
     * 行にキーが無ければ、その行の列は変えない（ELSE で元の値）。どの行にもキーが無い列は、SET 句に入れない
     *
     * @param list<array<string,int>> $rows
     * @param array<string,string> $columns 列の名前 → 行のキー
     * @return array{0:string, 1:list<int>, 2:list<int>} SET 句、SET 句の値、id の並び
     */
    private static function cases(array $rows, array $columns): array
    {
        $sets = [];
        $params = [];
        foreach ($columns as $column => $key) {
            $with = array_values(array_filter($rows, static fn (array $r): bool => array_key_exists($key, $r)));
            if ($with === []) {
                continue;
            }
            $sets[] = "$column = CASE id " . implode(' ', array_fill(0, count($with), 'WHEN ? THEN ?')) . " ELSE $column END";
            foreach ($with as $r) {
                $params[] = $r['id'];
                $params[] = $r[$key];
            }
        }
        return [implode(', ', $sets), $params, array_column($rows, 'id')];
    }

    /** @param list<int> $ids */
    private static function marks(array $ids): string
    {
        return implode(', ', array_fill(0, count($ids), '?'));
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
}
