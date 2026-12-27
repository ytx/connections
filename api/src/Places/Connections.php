<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 結線のテーブルの読み書き。HTTP のことは知らない。
 * 結線は、場所の中の 2 つの実物のポート（実物の id と、ポートの行の id の組）を結ぶ。
 * ケーブルも実物で、機器 A とケーブル、ケーブルと機器 B の 2 つの結線で表す。
 *
 * 決まり
 * - 1 つのポートに、結線は 1 つ。場所の行をロックした後で、両端のポートが a_* の列にも b_* の列にも現れないことを確かめる。
 *   テーブルの UNIQUE は同じ側の重なりしか防がないので、a の側と b の側にまたがる重なりは、この確かめだけが防ぐ。
 *   場所の中の結線を書き換える処理は、すべて場所の行のロックの後に行うので、同じ場所への同時の書き込みは、ここで順に並ぶ。
 * - ロックの順は Items と同じ（場所の行 → ほかの行）。この中では、場所 → 定義 → ポートの順に押さえる。
 * - 場所の行のロックを、トランザクションの最初の文にする（ロックの前に、ロックなしで読まない）。
 *   REPEATABLE READ では、最初のロックなしの読み取りの時点の内容が、トランザクションの終わりまで見え続ける。
 *   ロックの後に読み始めれば、先にロックを持っていた書き込みの結果が見える（ロックの前に読むと、
 *   待っている間に増えた結線が見えない）。結線と実物は、ロックなしで読む
 *   （ロックして読むと、すき間のロックが、ほかの場所の書き込みと絡む）。
 * - 警告（warning）は保存しない。読むたびに、いまのポートの形とオス・メスから PortMatch で計算する。
 *
 * @phpstan-type End array{item_id:int, port_id:int}
 * @phpstan-type Connection array{id:int, a:End, b:End, warning:?string}
 * @phpstan-type Port array{id:int, definition_id:int, shape:string, gender:string}
 * @phpstan-type PlacedItem array{id:int, definition_id:int, kind:string}
 * @phpstan-type Written array{connections:list<int>, item_id:?int}
 */
final class Connections
{
    public const END_MESSAGE = 'この場所の実物のポートを選んでください';
    public const VIA_MESSAGE = 'ポートが 2 個のケーブルを選んでください';
    public const VIA_BUSY_MESSAGE = 'つながっていないケーブルを選んでください';
    public const SAME_CABLE_MESSAGE = '同じケーブルには替えられません';
    public const SWAP_ITEM_MESSAGE = 'ポートが 2 個で、つながっているケーブルを選んでください';
    public const DIRECT_ONLY_MESSAGE = 'ケーブルをはさめるのは、直接の線だけです';

    private const SELECT = 'SELECT c.id, c.a_item_id, c.a_port_id, c.b_item_id, c.b_port_id,
            pa.shape AS a_shape, pa.gender AS a_gender, pb.shape AS b_shape, pb.gender AS b_gender
        FROM connections c
        JOIN definition_ports pa ON pa.id = c.a_port_id
        JOIN definition_ports pb ON pb.id = c.b_port_id';

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Places $places 場所の行のロックに使う（同じ PDO のもの）
     * @param Items $items ケーブルの実物を作るのに使う（同じ PDO のもの）
     * @param DiagramItems|null $diagramItems 送られた図の確かめと、作ったケーブルを図に載せるのに使う（同じ PDO のもの）。
     *   無いときに、図を送る・定義からケーブルを作ると LogicException（結線だけを見るテストのため、省ける）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Places $places,
        private readonly Items $items,
        private readonly ?DiagramItems $diagramItems = null,
    ) {
    }

    /** 場所の結線のすべて（warning つき）。作った順。問い合わせは 1 回 @return list<Connection> */
    public function inPlace(int $placeId): array
    {
        $st = $this->pdo->prepare(self::SELECT . ' WHERE c.place_id = ? ORDER BY c.id');
        $st->execute([$placeId]);
        return array_map(self::connection(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /** id で読む（warning つき）。id の順。無い id は飛ばす @param list<int> $ids @return list<Connection> */
    public function byIds(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $in = implode(', ', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare(self::SELECT . " WHERE c.id IN ($in) ORDER BY c.id");
        $st->execute($ids);
        return array_map(self::connection(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * その定義のポートのうち、結線で使われているものの行の id（小さい順）。
     * すべての場所の結線を見る。a_port_id か b_port_id に現れるもの
     *
     * 使うときの前提：ロックなしの読みなので、表示のためなら、そのまま呼んでよい。消してよいかの判断に使うなら、
     * 同じトランザクションの最初の文で定義の行を FOR UPDATE で押さえ、次にその定義のポートの行を FOR UPDATE で押さえた後に呼ぶ
     * （その 2 つより前に、トランザクションの中でロックなしで読まない）。結線を作る処理はポートの行を FOR SHARE で押さえるので、
     * ポートの行のロックで順に並び、作ったばかりの結線も見える。ポートを押さえずに読むと、作成中の結線を見落とし、
     * その後のポートの DELETE が、できたばかりの結線を外部キーの連鎖で黙って消す
     *
     * @return list<int>
     */
    public function usedPortIds(int $definitionId): array
    {
        $st = $this->pdo->prepare(
            'SELECT c.a_port_id AS port_id FROM connections c JOIN definition_ports p ON p.id = c.a_port_id WHERE p.definition_id = ?
             UNION
             SELECT c.b_port_id FROM connections c JOIN definition_ports p ON p.id = c.b_port_id WHERE p.definition_id = ?
             ORDER BY port_id'
        );
        $st->execute([$definitionId, $definitionId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
    }

    /**
     * 図が、その場所のものに見えるか。ロックなしの 1 回の読み（場所のトランザクションの外での、先の確かめ）。
     * 読んだ後に図が消されることがあるので、connect などは、場所の行のロックの後に、もう一度確かめる
     */
    public function diagramLooksInPlace(int $diagramId, int $placeId): bool
    {
        return $this->diagramItems()->placeIdOfDiagram($diagramId) === $placeId;
    }

    /**
     * 結線を作る。via が null なら A と B を直接。via があれば、ケーブルの実物をはさんで 2 つ（A → ケーブル、ケーブル → B）。
     * ケーブルを作る場合も含めて、1 つのトランザクション（途中で失敗したら、実物も結線も残らない）。
     * 本文の形（整数か、両端が同じでないか、など）は、呼ぶ側が確かめてから呼ぶ。
     *
     * @param End $a
     * @param End $b
     * @param array{item_id:int}|array{definition_id:int, x:int, y:int}|null $via
     * @param int|null $diagramId 開いている結線図。ケーブルを作るとき（via に definition_id があるとき）は、そのケーブルを、via の位置で
     *   この図に載せる（呼ぶ側が必須にする）。持っているケーブル（via に item_id）や直接の結線では、何も載せないが、
     *   送られたときは、この場所の図かを確かめる（場所の行のロックの後に。誤りは diagram_id の欄）
     * @return Written 作った結線の id（作った順）と、作ったケーブルの実物の id
     * @throws \OutOfBoundsException その人の場所が無い
     * @throws InvalidConnection 実物やポートが、この場所のものでない。ケーブルが条件に合わない。図がこの場所のものでない・無い
     * @throws PortTaken どちらかのポートに、すでに結線がある
     * @throws TooManyItems ケーブルを作ると、実物の数が上限を超える
     */
    public function connect(int $placeId, int $ownerId, array $a, array $b, ?array $via, ?int $diagramId = null): array
    {
        if (isset($via['definition_id']) && $diagramId === null) {
            // 作ったケーブルが、どの図にも載らずにできてしまう。必須の確かめはコントローラにあるので、ここに来るのは呼び手の誤り
            throw new \LogicException('定義からケーブルを作るときは、diagram_id が要ります');
        }
        return $this->transaction(function () use ($placeId, $ownerId, $a, $b, $via, $diagramId): array {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('場所がありません');
            }
            return $this->connectInLockedPlace($placeId, $ownerId, $a, $b, $via, $diagramId, null);
        });
    }

    /**
     * 結線を外す。ほかの人の結線は外さない。
     * 結線の place_id をトランザクションの前にロックなしで読み、場所の行を押さえ、place_id も条件に入れて消す
     *
     * @return bool 消したか
     */
    public function delete(int $connectionId, int $ownerId): bool
    {
        $placeId = $this->placeIdOf($connectionId);
        if ($placeId === null) {
            return false;
        }
        return $this->transaction(function () use ($connectionId, $ownerId, $placeId): bool {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                return false;
            }
            $st = $this->pdo->prepare('DELETE FROM connections WHERE id = ? AND place_id = ?');
            $st->execute([$connectionId, $placeId]);
            return $st->rowCount() > 0;
        });
    }

    /**
     * ケーブルを替える。元のケーブル（ポートがちょうど 2 個で、1 つ以上つながっている）の結線を、
     * 替わりのケーブル（条件は connect の via と同じ）の、並びが同じ番目のポートへ移す。
     * 定義から新しく作るケーブルは、元のケーブルが載っている図の全部に、元の位置から DiagramItems::SWAP_OFFSET ずらして載せる
     * （元のケーブルがどの図にも載っていなければ、載せない）。すでにある実物へ替えるときは、図の載せ方を変えない。
     * 元のケーブルは、つながっていない実物として残る（図からも外さない）。
     * 実物の place_id はトランザクションの前に読む（ロックの前に読まないため。上の決まり）
     *
     * @param array{item_id:int}|array{definition_id:int} $with
     * @return Written 移した結線の id と、作ったケーブルの実物の id
     * @throws \OutOfBoundsException その人の実物が無い
     * @throws InvalidConnection 元か替わりのケーブルが、条件に合わない
     * @throws PortTaken 移す先のポートに、すでに結線がある（替わりのケーブルが空いていることを確かめるので、起きないはず）
     * @throws TooManyItems
     */
    public function swap(int $itemId, int $ownerId, array $with): array
    {
        $found = $this->items->find($itemId) ?? throw new \OutOfBoundsException('実物がありません');
        $placeId = $found['place_id'];
        return $this->transaction(function () use ($itemId, $ownerId, $with, $placeId): array {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('実物がありません');
            }
            $withItemId = $with['item_id'] ?? null;
            $withDefinitionId = $with['definition_id'] ?? null;
            $definitionOk = $withDefinitionId === null || $this->isOwnCable($withDefinitionId, $ownerId);
            $items = $this->itemsIn($placeId, array_values(array_filter([$itemId, $withItemId])));
            $original = $items[$itemId] ?? throw new \OutOfBoundsException('実物がありません');

            $e = [];
            $oldPorts = $this->cablePorts($original);
            $moving = $this->touching($placeId, $itemId);
            if ($oldPorts === null || $moving === []) {
                $e['item'] = self::SWAP_ITEM_MESSAGE;
            }
            $newPorts = null;
            if ($withItemId !== null) {
                $replacement = $items[$withItemId] ?? null;
                $newPorts = $replacement === null ? null : $this->cablePorts($replacement);
                if ($withItemId === $itemId) {
                    $e['via'] = self::SAME_CABLE_MESSAGE;
                } elseif ($newPorts === null) {
                    $e['via'] = self::VIA_MESSAGE;
                } elseif ($this->touching($placeId, $withItemId) !== []) {
                    $e['via'] = self::VIA_BUSY_MESSAGE;
                }
            } else {
                $newPorts = $definitionOk && $withDefinitionId !== null ? $this->twoPorts($withDefinitionId) : null;
                if ($newPorts === null) {
                    $e['via'] = self::VIA_MESSAGE;
                }
            }
            if ($e !== [] || $oldPorts === null || $newPorts === null) {
                throw new InvalidConnection($e);
            }

            $createdId = null;
            if ($withDefinitionId !== null) {
                $createdId = $this->createCable($placeId, $ownerId, $withDefinitionId);
                $this->diagramItems()->copyInLockedPlace($original['id'], $createdId);
            }
            $newItemId = $createdId ?? (int) $withItemId;
            // 並びが同じ番目のポートへ
            $map = [$oldPorts[0]['id'] => $newPorts[0]['id'], $oldPorts[1]['id'] => $newPorts[1]['id']];
            $moved = [];
            foreach ($moving as $c) {
                $side = $c['a_item_id'] === $itemId ? 'a' : 'b';
                $port = $side === 'a' ? $c['a_port_id'] : $c['b_port_id'];
                $st = $this->pdo->prepare(
                    "UPDATE connections SET {$side}_item_id = ?, {$side}_port_id = ? WHERE id = ? AND place_id = ? AND {$side}_item_id = ?"
                );
                try {
                    $st->execute([$newItemId, $map[$port], $c['id'], $placeId, $itemId]);
                } catch (\PDOException $ex) {
                    throw self::isDuplicate($ex) ? new PortTaken('ポートに結線があります', 0, $ex) : $ex;
                }
                if ($st->rowCount() > 0) {
                    $moved[] = $c['id'];
                }
            }
            return ['connections' => $moved, 'item_id' => $createdId];
        });
    }

    /**
     * 結線の場所の id。無ければ null。持ち主は確かめない。
     * トランザクションの外で呼ぶ（結線の id しか分からない書き込みが、トランザクションの前に場所の id を知るため。
     * 呼ぶ側は、場所の行を押さえた後に、結線がまだその場所のものかを確かめる）
     */
    public function placeIdOf(int $connectionId): ?int
    {
        $st = $this->pdo->prepare('SELECT place_id FROM connections WHERE id = ?');
        $st->execute([$connectionId]);
        $placeId = $st->fetchColumn();
        return $placeId === false ? null : (int) $placeId;
    }

    /**
     * 直接つなぐに変える。両端がつながった、ポートが 2 個のケーブルの、2 つの結線を消し、両隣を直接つなぐ
     * （ケーブルの 1 つ目の結線の相手を a、2 つ目の相手を b に。結線は id の順）。
     * ケーブルが汎用の定義の写しから作った実物で、名前も長さの上書きも入っていなければ、ケーブルの実物も消す
     * （図に載せた行は、外部キーで一緒に消える）。それ以外は、つながっていない実物として残す（図からも外さない）。
     * 「汎用の写し」は、実物の定義の取り込み元（source_definition_id）の generic_key が NULL でないもの（隠された汎用の定義でも）。
     * 実物の place_id はトランザクションの前に読み、場所の行を押さえた後に、実物がまだその場所のものかを読み直す。
     * ロックの順は、場所 → 定義（FOR SHARE）→ ポート（FOR SHARE）
     *
     * @return array{connection:int, removed_item_id:?int} 作った直接の結線の id と、消したケーブルの実物の id
     * @throws \OutOfBoundsException その人の実物が無い
     * @throws InvalidConnection 両端がつながった 2 ポートのケーブルでない・両隣が同じ実物（item の欄）
     */
    public function bypass(int $itemId, int $ownerId): array
    {
        $placeId = $this->items->placeIdOf($itemId) ?? throw new \OutOfBoundsException('実物がありません');
        return $this->transaction(function () use ($itemId, $ownerId, $placeId): array {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('実物がありません');
            }
            $cable = $this->itemsIn($placeId, [$itemId])[$itemId] ?? throw new \OutOfBoundsException('実物がありません');
            $removable = $cable['kind'] === 'cable' && $this->isPlainGenericCopy($placeId, $cable);
            $cablePorts = $this->cablePorts($cable);
            $through = $this->touching($placeId, $itemId);
            if ($cablePorts === null || count($through) !== 2) {
                throw new InvalidConnection(['item' => self::SWAP_ITEM_MESSAGE]);
            }
            // 両隣の端（ケーブルの側でないほう）
            [$a, $b] = array_map(static fn (array $c): array => $c['a_item_id'] === $itemId
                ? ['item_id' => $c['b_item_id'], 'port_id' => $c['b_port_id']]
                : ['item_id' => $c['a_item_id'], 'port_id' => $c['a_port_id']], $through);
            if ($a['item_id'] === $b['item_id']) {
                throw new InvalidConnection(['item' => ConnectionController::SAME_ITEM_MESSAGE]);
            }
            // 両隣のポートを押さえる（connect と同じ。作る結線が、定義の保存で消えるポートを指さないように）
            $this->portsById([$a['port_id'], $b['port_id']]);

            $this->pdo->prepare('DELETE FROM connections WHERE id IN (?, ?) AND place_id = ?')
                ->execute([$through[0]['id'], $through[1]['id'], $placeId]);
            $connectionId = $this->insert($placeId, $a, $b);
            if ($removable) {
                $this->pdo->prepare('DELETE FROM items WHERE id = ? AND place_id = ?')->execute([$itemId, $placeId]);
            }
            return ['connection' => $connectionId, 'removed_item_id' => $removable ? $itemId : null];
        });
    }

    /**
     * 直接の線に、ケーブルをはさむ。その結線を消し、ケーブルをはさんだ 2 つ（元の a → ケーブル、ケーブル → 元の b）を作る。
     * ケーブルの検査、作り方、図への載せ方は connect の via と同じ（定義から作るケーブルは、$diagramId の図にだけ載せる）。
     * 結線の place_id はトランザクションの前に読み、場所の行を押さえた後に、結線がまだその場所のものかを読み直す。
     * 途中で失敗したら、元の結線は残る
     *
     * @param array{item_id:int}|array{definition_id:int, x:int, y:int} $via
     * @return Written
     * @throws \OutOfBoundsException その人の結線が無い
     * @throws InvalidConnection 結線の端にケーブルがある（connection の欄）。ケーブルや図が条件に合わない（connect と同じ欄）
     * @throws PortTaken
     * @throws TooManyItems
     */
    public function insertCable(int $connectionId, int $ownerId, array $via, ?int $diagramId): array
    {
        if (isset($via['definition_id']) && $diagramId === null) {
            throw new \LogicException('定義からケーブルを作るときは、diagram_id が要ります');
        }
        $placeId = $this->placeIdOf($connectionId) ?? throw new \OutOfBoundsException('結線がありません');
        return $this->transaction(function () use ($connectionId, $ownerId, $via, $diagramId, $placeId): array {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('結線がありません');
            }
            // ロックの後の読み直し。読んだ後に、結線が消えていれば、見つからない扱い
            $st = $this->pdo->prepare('SELECT a_item_id, a_port_id, b_item_id, b_port_id FROM connections WHERE id = ? AND place_id = ?');
            $st->execute([$connectionId, $placeId]);
            $r = $st->fetch(\PDO::FETCH_ASSOC);
            if (!is_array($r)) {
                throw new \OutOfBoundsException('結線がありません');
            }
            $a = ['item_id' => (int) $r['a_item_id'], 'port_id' => (int) $r['a_port_id']];
            $b = ['item_id' => (int) $r['b_item_id'], 'port_id' => (int) $r['b_port_id']];
            foreach ($this->itemsIn($placeId, [$a['item_id'], $b['item_id']]) as $end) {
                if ($end['kind'] === 'cable') {
                    throw new InvalidConnection(['connection' => self::DIRECT_ONLY_MESSAGE]);
                }
            }
            if (isset($via['item_id']) && in_array($via['item_id'], [$a['item_id'], $b['item_id']], true)) {
                throw new InvalidConnection(['via' => ConnectionController::VIA_IS_END_MESSAGE]);
            }
            return $this->connectInLockedPlace($placeId, $ownerId, $a, $b, $via, $diagramId, $connectionId);
        });
    }

    /**
     * 結線の端を、別の端子へ替える（挿し直し）。$from（その結線の、どちらかの端）を外し、残る側と $to を直接つなぐ。
     * 残る側は、元の結線で居た側（a か b）のまま。元の結線を消して新しく作るので、結線の id は変わる。
     * $to が $from と同じなら、何も変えずに、いまの結線を返す。
     * 形やオス・メスが合わなくても、つなぐこと自体は止めない（警告は、読むときに計算する）。
     * 残る側と $to が同じ実物なら誤り（つなぐ API の直接の結線と同じ。残る側がケーブルの端子なら、ケーブルと $to の実物は別なので通る）。
     * 結線の place_id はトランザクションの前に読み、場所の行を押さえた後に、結線がまだその場所のものかを読み直す。
     * 消すのと作るのは 1 つのトランザクションなので、途中で失敗したら、元の結線は残る
     *
     * @param End $from
     * @param End $to
     * @return Written 新しい結線（変えなかったときは、元の結線）の id
     * @throws \OutOfBoundsException その人の結線が無い
     * @throws InvalidConnection $from がその結線の端でない（from の欄）。$to がこの場所の実物の端子でない・残る側と同じ実物（to の欄）
     * @throws PortTaken $to に、すでに結線がある
     */
    public function move(int $connectionId, int $ownerId, array $from, array $to): array
    {
        $placeId = $this->placeIdOf($connectionId) ?? throw new \OutOfBoundsException('結線がありません');
        return $this->transaction(function () use ($connectionId, $ownerId, $from, $to, $placeId): array {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null) {
                throw new \OutOfBoundsException('結線がありません');
            }
            // ロックの後の読み直し。読んだ後に、結線が消えていれば、見つからない扱い
            $st = $this->pdo->prepare('SELECT a_item_id, a_port_id, b_item_id, b_port_id FROM connections WHERE id = ? AND place_id = ?');
            $st->execute([$connectionId, $placeId]);
            $r = $st->fetch(\PDO::FETCH_ASSOC);
            if (!is_array($r)) {
                throw new \OutOfBoundsException('結線がありません');
            }
            $a = ['item_id' => (int) $r['a_item_id'], 'port_id' => (int) $r['a_port_id']];
            $b = ['item_id' => (int) $r['b_item_id'], 'port_id' => (int) $r['b_port_id']];
            if ($from === $a) {
                [$side, $staying] = ['a', $b];
            } elseif ($from === $b) {
                [$side, $staying] = ['b', $a];
            } else {
                throw new InvalidConnection(['from' => self::END_MESSAGE]);
            }
            if ($to === $from) {
                return ['connections' => [$connectionId], 'item_id' => null];
            }
            if ($to['item_id'] === $staying['item_id']) {
                throw new InvalidConnection(['to' => ConnectionController::SAME_ITEM_MESSAGE]);
            }
            [$newA, $newB] = $side === 'a' ? [$to, $staying] : [$staying, $to];
            try {
                return $this->connectInLockedPlace($placeId, $ownerId, $newA, $newB, null, null, $connectionId);
            } catch (InvalidConnection $e) {
                // connectInLockedPlace の欄（a、b）を、この API の欄に写す。動かした側は to、残る側は from
                $fields = [];
                foreach ($e->fields as $key => $message) {
                    $fields[$key === $side ? 'to' : ($key === 'a' || $key === 'b' ? 'from' : $key)] = $message;
                }
                throw new InvalidConnection($fields);
            }
        });
    }

    /**
     * 結線を作る処理のうち、場所の行を押さえた後の部分（検査と、作る部分）。connect、insertCable、move が使う。
     * $replacing を渡すと、その結線（insertCable では両端が $a と $b のもの、move では片方の端を替える前のもの）のポートは空いているとみなし、検査がすべて通った後で、
     * 新しい結線を作る直前に消す（ロックする読みを、書き込みより先に済ませるため）
     *
     * @param End $a
     * @param End $b
     * @param array{item_id:int}|array{definition_id:int, x:int, y:int}|null $via
     * @return Written
     */
    private function connectInLockedPlace(int $placeId, int $ownerId, array $a, array $b, ?array $via, ?int $diagramId, ?int $replacing): array
    {
        $viaItemId = $via['item_id'] ?? null;
        $viaDefinitionId = $via['definition_id'] ?? null;
        $cableDefinitionOk = $viaDefinitionId === null || $this->isOwnCable($viaDefinitionId, $ownerId);
        $items = $this->itemsIn($placeId, array_values(array_filter([$a['item_id'], $b['item_id'], $viaItemId])));
        $ports = $this->portsById([$a['port_id'], $b['port_id']]);

        $e = [];
        $portA = self::end($a, $items, $ports);
        $portB = self::end($b, $items, $ports);
        if ($portA === null) {
            $e['a'] = self::END_MESSAGE;
        }
        if ($portB === null) {
            $e['b'] = self::END_MESSAGE;
        }
        if ($diagramId !== null && !$this->diagramItems()->diagramInLockedPlace($diagramId, $placeId)) {
            $e['diagram_id'] = ItemInput::DIAGRAM_MESSAGE;
        }
        $cablePorts = null;
        if ($viaItemId !== null) {
            $cable = $items[$viaItemId] ?? null;
            $cablePorts = $cable === null ? null : $this->cablePorts($cable);
            if ($cablePorts === null) {
                $e['via'] = self::VIA_MESSAGE;
            } elseif ($this->touching($placeId, $viaItemId) !== []) {
                $e['via'] = self::VIA_BUSY_MESSAGE;
            }
        } elseif ($viaDefinitionId !== null) {
            $cablePorts = $cableDefinitionOk ? $this->twoPorts($viaDefinitionId) : null;
            if ($cablePorts === null) {
                $e['via'] = self::VIA_MESSAGE;
            }
        }
        if ($e !== [] || $portA === null || $portB === null) {
            throw new InvalidConnection($e);
        }
        if ($this->isTaken($a, $replacing) || $this->isTaken($b, $replacing)) {
            throw new PortTaken('ポートに結線があります');
        }

        if ($replacing !== null) {
            $this->pdo->prepare('DELETE FROM connections WHERE id = ? AND place_id = ?')->execute([$replacing, $placeId]);
        }
        if ($via === null || $cablePorts === null) {
            return ['connections' => [$this->insert($placeId, $a, $b)], 'item_id' => null];
        }
        $createdId = null;
        if ($viaDefinitionId !== null) {
            $createdId = $this->createCable($placeId, $ownerId, $viaDefinitionId);
            if ($diagramId !== null) {
                // 図は、上でこの場所のものだと確かめてある
                $this->diagramItems()->addInLockedPlace($diagramId, $placeId, $createdId, (int) $via['x'], (int) $via['y']);
            }
        }
        $cableId = $createdId ?? (int) $viaItemId;
        [$forA, $forB] = PortMatch::cableEnds($portA, $portB, $cablePorts);
        return [
            'connections' => [
                $this->insert($placeId, $a, ['item_id' => $cableId, 'port_id' => $forA]),
                $this->insert($placeId, ['item_id' => $cableId, 'port_id' => $forB], $b),
            ],
            'item_id' => $createdId,
        ];
    }

    /**
     * 汎用の定義の写しから作った実物で、名前も長さの上書きも入っていないか。
     * 実物の行は、ロックなしで読む（場所の行のロックの後なので、最新の内容。実物の書き換えは、場所の行のロックの後に行われる）。
     * 定義の行（実物の定義と、その取り込み元）は FOR SHARE で押さえて読む
     *
     * @param PlacedItem $item
     */
    private function isPlainGenericCopy(int $placeId, array $item): bool
    {
        $st = $this->pdo->prepare('SELECT 1 FROM items WHERE id = ? AND place_id = ? AND name IS NULL AND cable_length_cm IS NULL');
        $st->execute([$item['id'], $placeId]);
        $plain = $st->fetchColumn() !== false;
        $st = $this->pdo->prepare(
            'SELECT g.generic_key FROM definitions d JOIN definitions g ON g.id = d.source_definition_id WHERE d.id = ? FOR SHARE'
        );
        $st->execute([$item['definition_id']]);
        $key = $st->fetchColumn();
        return $plain && $key !== false && $key !== null;
    }

    /** 自分の、種類がケーブルの定義か（隠したものも使える）。定義の行を FOR SHARE で押さえる */
    private function isOwnCable(int $definitionId, int $ownerId): bool
    {
        $st = $this->pdo->prepare('SELECT kind FROM definitions WHERE id = ? AND owner_id = ? FOR SHARE');
        $st->execute([$definitionId, $ownerId]);
        return $st->fetchColumn() === 'cable';
    }

    /**
     * この場所の実物のうち、指した id のもの（id → 実物）。ロックなしで読む
     * （場所の行のロックの後なので、最新の内容。実物の追加と削除は、場所の行のロックの後に行われる）
     *
     * @param list<int> $ids
     * @return array<int, PlacedItem>
     */
    private function itemsIn(int $placeId, array $ids): array
    {
        $in = implode(', ', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare(
            "SELECT i.id, i.definition_id, d.kind FROM items i JOIN definitions d ON d.id = i.definition_id
             WHERE i.place_id = ? AND i.id IN ($in)"
        );
        $st->execute([$placeId, ...$ids]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(int) $r['id']] = [
                'id' => (int) $r['id'],
                'definition_id' => (int) $r['definition_id'],
                'kind' => (string) $r['kind'],
            ];
        }
        return $out;
    }

    /**
     * ポートの行（id → 行）。FOR SHARE で押さえる（確かめた後に、定義の保存でポートが消えて、INSERT が外部キーで失敗しないように）
     *
     * @param list<int> $ids
     * @return array<int, Port>
     */
    private function portsById(array $ids): array
    {
        $in = implode(', ', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare("SELECT id, definition_id, shape, gender FROM definition_ports WHERE id IN ($in) FOR SHARE");
        $st->execute($ids);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(int) $r['id']] = self::port($r);
        }
        return $out;
    }

    /** 実物がケーブルで、ポートがちょうど 2 個なら、そのポート（並びの順） @param PlacedItem $item @return array{0:Port, 1:Port}|null */
    private function cablePorts(array $item): ?array
    {
        return $item['kind'] === 'cable' ? $this->twoPorts($item['definition_id']) : null;
    }

    /** 定義のポートが、ちょうど 2 個なら、そのポート（並びの順。FOR SHARE で押さえる） @return array{0:Port, 1:Port}|null */
    private function twoPorts(int $definitionId): ?array
    {
        $st = $this->pdo->prepare(
            'SELECT id, definition_id, shape, gender FROM definition_ports WHERE definition_id = ? ORDER BY position, id FOR SHARE'
        );
        $st->execute([$definitionId]);
        $rows = $st->fetchAll(\PDO::FETCH_ASSOC);
        return count($rows) === 2 ? [self::port($rows[0]), self::port($rows[1])] : null;
    }

    /**
     * 実物の結線（a の側か b の側に、その実物があるもの）。id の順
     *
     * @return list<array{id:int, a_item_id:int, a_port_id:int, b_item_id:int, b_port_id:int}>
     */
    private function touching(int $placeId, int $itemId): array
    {
        $st = $this->pdo->prepare(
            'SELECT id, a_item_id, a_port_id, b_item_id, b_port_id FROM connections
             WHERE place_id = ? AND (a_item_id = ? OR b_item_id = ?) ORDER BY id'
        );
        $st->execute([$placeId, $itemId, $itemId]);
        return array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'a_item_id' => (int) $r['a_item_id'],
            'a_port_id' => (int) $r['a_port_id'],
            'b_item_id' => (int) $r['b_item_id'],
            'b_port_id' => (int) $r['b_port_id'],
        ], $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /** そのポートが、a_* の列か b_* の列に、すでに現れるか（$except の結線は数えない） @param End $end */
    private function isTaken(array $end, ?int $except): bool
    {
        $st = $this->pdo->prepare(
            'SELECT 1 FROM connections WHERE ((a_item_id = ? AND a_port_id = ?) OR (b_item_id = ? AND b_port_id = ?)) AND id <> ? LIMIT 1'
        );
        $st->execute([$end['item_id'], $end['port_id'], $end['item_id'], $end['port_id'], $except ?? 0]);
        return $st->fetchColumn() !== false;
    }

    /**
     * ケーブルの実物を作る（どの図にも載せない。載せるのは呼ぶ側）
     *
     * @throws InvalidConnection 定義が無い（isOwnCable で押さえているので、起きないはず）
     * @throws TooManyItems
     */
    private function createCable(int $placeId, int $ownerId, int $definitionId): int
    {
        try {
            return $this->items->insertInLockedPlace($placeId, $ownerId, $definitionId, null, null);
        } catch (\DomainException) {
            throw new InvalidConnection(['via' => self::VIA_MESSAGE]);
        }
    }

    private function diagramItems(): DiagramItems
    {
        return $this->diagramItems ?? throw new \LogicException('DiagramItems が渡されていません');
    }

    /**
     * @param End $a
     * @param End $b
     * @throws PortTaken UNIQUE に当たった（確かめた後なので起きないはずだが、500 にしない）
     */
    private function insert(int $placeId, array $a, array $b): int
    {
        try {
            $this->pdo->prepare(
                'INSERT INTO connections (place_id, a_item_id, a_port_id, b_item_id, b_port_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
            )->execute([$placeId, $a['item_id'], $a['port_id'], $b['item_id'], $b['port_id'], $this->now()]);
        } catch (\PDOException $e) {
            throw self::isDuplicate($e) ? new PortTaken('ポートに結線があります', 0, $e) : $e;
        }
        return (int) $this->pdo->lastInsertId();
    }

    /**
     * 本文の端が、この場所の実物の、その実物の定義のポートなら、そのポート
     *
     * @param End $end
     * @param array<int, PlacedItem> $items
     * @param array<int, Port> $ports
     * @return Port|null
     */
    private static function end(array $end, array $items, array $ports): ?array
    {
        $item = $items[$end['item_id']] ?? null;
        $port = $ports[$end['port_id']] ?? null;
        return $item !== null && $port !== null && $port['definition_id'] === $item['definition_id'] ? $port : null;
    }

    /** @param array<string,mixed> $r @return Port */
    private static function port(array $r): array
    {
        return ['id' => (int) $r['id'], 'definition_id' => (int) $r['definition_id'], 'shape' => (string) $r['shape'], 'gender' => (string) $r['gender']];
    }

    /** @param array<string,mixed> $r @return Connection */
    private static function connection(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'a' => ['item_id' => (int) $r['a_item_id'], 'port_id' => (int) $r['a_port_id']],
            'b' => ['item_id' => (int) $r['b_item_id'], 'port_id' => (int) $r['b_port_id']],
            'warning' => PortMatch::warning(
                ['shape' => (string) $r['a_shape'], 'gender' => (string) $r['a_gender']],
                ['shape' => (string) $r['b_shape'], 'gender' => (string) $r['b_gender']],
            ),
        ];
    }

    private static function isDuplicate(\PDOException $e): bool
    {
        return ($e->errorInfo[1] ?? null) === 1062;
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
