<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Places\Connections;
use App\Places\Items;

/**
 * 定義とポートのテーブルの読み書き。HTTP のことは知らない。
 *
 * 消せないものの決まり（外部キーは CASCADE のまま。退会が、利用者の行を消して連鎖で全部を消せるように、アプリで守る）
 * - 結線で使っているポートは、保存でも取り込みでも消せない（writeContent が PortInUse を投げる）。
 * - 実物がある定義は消せない（delete が DefinitionInUse を投げる）。
 * - 実物がある定義は、ケーブルへ、またはケーブルから種類を変えられない（replace が KindInUse を投げる）。
 * - いずれも、トランザクションの最初の文で定義の行を FOR UPDATE で押さえ（保存では、続けてポートの行も FOR UPDATE）、
 *   その後に、使っているかを読む。その前に、トランザクションの中でロックなしで読まない
 *   （REPEATABLE READ では、最初のロックなしの読みの時点で、見える内容が決まる）。
 *   結線を作る処理はポートの行を、実物を作る処理は定義の行を FOR SHARE で押さえるので、ここで順に並ぶ。
 * - 定義の削除は、場所の行をロックしない（結線を作る処理は「場所 → 定義」の順なので、逆の順にするとデッドロックになる）。
 *
 * @phpstan-import-type Input from DefinitionInput
 * @phpstan-type RowPort array{id:int, port_key:string, label:string, shape:string, gender:string, standard:string, direction:string}
 * @phpstan-type Row array{id:int, owner_id:int, kind:string, maker:string, model:string, name:string, purchase_url:?string, manual_url:?string, memo:string, width_cm:?float, depth_cm:?float, height_cm:?float, cable_length_cm:?float, version:int, source_definition_id:?int, source_version:?int, import_count:int, hidden:bool, generic:bool, updated_at:string, ports:list<RowPort>}
 * @phpstan-type ListRow array{id:int, owner_id:int, kind:string, maker:string, model:string, name:string, version:int, source_definition_id:?int, source_version:?int, import_count:int, hidden:bool, generic:bool, updated_at:string, port_count:int}
 */
final class Definitions
{
    public const MAX_PER_OWNER = 500;
    public const CATALOG_PAGE_SIZE = 30;
    public const MAX_COPIES = 50;

    /** 一覧に使う列（ポートの数を含む） */
    private const LIST_COLUMNS = 'd.id, d.owner_id, d.kind, d.maker, d.model, d.name, d.version, d.source_definition_id, d.source_version,
        d.import_count, d.hidden_at, d.generic_key, d.updated_at,
        (SELECT COUNT(*) FROM definition_ports p WHERE p.definition_id = d.id) AS port_count';

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Connections $connections 使っているポートを調べるのに使う（同じ PDO のもの）
     * @param Items $items 定義の実物の数を調べるのに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Connections $connections,
        private readonly Items $items,
    ) {
    }

    /** @return Row|null */
    public function find(int $id): ?array
    {
        if ($this->pdo->inTransaction()) {
            return $this->load($id, false);
        }
        // 定義の行とポートを、同じ時点の内容として読む（版番号と内容を食い違わせない）
        return $this->transaction(fn (): ?array => $this->load($id, false));
    }

    /**
     * @param Input $input
     * @return int 新しい定義の id
     * @throws TooManyDefinitions 持ち主の定義が、すでに上限の数ある
     */
    public function create(int $ownerId, array $input): int
    {
        return $this->transaction(function () use ($ownerId, $input): int {
            $this->lockOwnerUnderLimit($ownerId);
            return $this->insert($ownerId, $input, null, null);
        });
    }

    /**
     * 汎用の定義を作る（GenericCatalog だけが使う）。持ち主は汎用の持ち主。上限の検査は create と同じ
     *
     * @param Input $input ポートは port_key を持つ（一覧のファイルの固定の値）
     * @return int 新しい定義の id
     * @throws TooManyDefinitions
     */
    public function createGeneric(int $ownerId, string $genericKey, array $input): int
    {
        return $this->transaction(function () use ($ownerId, $genericKey, $input): int {
            $this->lockOwnerUnderLimit($ownerId);
            return $this->insert($ownerId, $input, null, null, $genericKey);
        });
    }

    /**
     * 汎用の定義を、隠す、または隠すのをやめる。版番号と updated_at は変えない。
     * 隠しても消さないので、写しと、その実物は壊れない（写しからは、取り込み元が見えなくなるだけ）
     */
    public function setGenericHidden(int $id, bool $hidden): void
    {
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ? AND generic_key IS NOT NULL')
            ->execute([$hidden ? $this->now() : null, $id]);
    }

    /**
     * 汎用の定義の持ち主（users の system_key = 'generic' の行。0019 が入れ、0022 が印を付ける）の id
     *
     * @throws \RuntimeException 行が無い
     */
    public function genericOwnerId(): int
    {
        $st = $this->pdo->prepare('SELECT id FROM users WHERE system_key = ?');
        $st->execute([GenericCatalog::OWNER_SYSTEM_KEY]);
        $id = $st->fetchColumn();
        if ($id === false) {
            throw new \RuntimeException('汎用の定義の持ち主の行がありません');
        }
        return (int) $id;
    }

    /**
     * 自動ではさむ候補の、汎用のケーブル。隠されていない、種類がケーブル、ポートが 2 個のもの。generic_key の順。
     * ポートは並びの順（position、id）
     *
     * @return list<array{id:int, generic_key:string, ports:array{0:array{shape:string, gender:string}, 1:array{shape:string, gender:string}}}>
     */
    public function genericCables(): array
    {
        $st = $this->pdo->query(
            "SELECT d.id, d.generic_key, p.shape, p.gender FROM definitions d JOIN definition_ports p ON p.definition_id = d.id
             WHERE d.generic_key IS NOT NULL AND d.hidden_at IS NULL AND d.kind = 'cable'
               AND (SELECT COUNT(*) FROM definition_ports c WHERE c.definition_id = d.id) = 2
             ORDER BY d.generic_key, p.position, p.id"
        );
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $key = (string) $r['generic_key'];
            $out[$key] ??= ['id' => (int) $r['id'], 'generic_key' => $key, 'ports' => []];
            $out[$key]['ports'][] = ['shape' => (string) $r['shape'], 'gender' => (string) $r['gender']];
        }
        /** @var list<array{id:int, generic_key:string, ports:array{0:array{shape:string, gender:string}, 1:array{shape:string, gender:string}}}> */
        return array_values($out);
    }

    /**
     * ほかの人の定義の写しを作る。元の内容と版番号は、元の行をロックした後に読む
     * （写しの内容と、覚える版番号を、同じ時点のものにする）。
     * 自分の定義かどうかは、呼ぶ側が確かめる。
     *
     * @return int 写しの id
     * @throws TooManyDefinitions 持ち主の定義が、すでに上限の数ある
     * @throws SourceUnavailable 元の定義が、無い、または隠されている
     */
    public function createCopy(int $ownerId, int $sourceId): int
    {
        return $this->transaction(function () use ($ownerId, $sourceId): int {
            $this->lockOwnerUnderLimit($ownerId);
            return $this->insertCopy($ownerId, $sourceId);
        });
    }

    /**
     * 線を引いたときにはさむ、汎用のケーブルの写し。自分の定義のうち、取り込み元がその定義で、種類がケーブル、
     * ポートが 2 個のものがあれば、いちばん古いもの。無ければ、写しを作る（createCopy と同じ。取り込まれた回数も 1 増える）。
     * 場所のトランザクションの外で呼ぶ（ロックの順は、自分の users の行 → 元の定義。場所の行は押さえない）
     *
     * @return int 写しの id
     * @throws TooManyDefinitions 写しを作るときに、持ち主の定義が、すでに上限の数ある
     * @throws SourceUnavailable 元の定義が、無い、または隠されている
     */
    public function copyOfGeneric(int $ownerId, int $genericId): int
    {
        // ふつうは、ロックなしの読みで見つかる
        $found = $this->fittingCopy($ownerId, $genericId);
        if ($found !== null) {
            return $found;
        }
        return $this->transaction(function () use ($ownerId, $genericId): int {
            // 利用者の行を押さえた後に、もう一度探す（同じ人の同時の線で、写しが 2 つできないように）。
            // 見つかれば、上限の数に達していても、それを使う
            $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
            $found = $this->fittingCopy($ownerId, $genericId);
            if ($found !== null) {
                return $found;
            }
            if ($this->countByOwner($ownerId) >= self::MAX_PER_OWNER) {
                throw new TooManyDefinitions('定義の数が上限です');
            }
            return $this->insertCopy($ownerId, $genericId);
        });
    }

    /**
     * 自分の定義のうち、取り込み元がその定義で、種類がケーブル、ポートが 2 個で、2 つのポートの（形、オス・メス）の組が
     * 元の定義のいまの組と同じ（順は問わない）もののうち、いちばん古いもの。名前、長さ、向きなどは見ない。ロックなしで読む
     */
    private function fittingCopy(int $ownerId, int $sourceId): ?int
    {
        $st = $this->pdo->prepare('SELECT shape, gender FROM definition_ports WHERE definition_id = ?');
        $st->execute([$sourceId]);
        $want = self::portPairs($st->fetchAll(\PDO::FETCH_ASSOC));
        $st = $this->pdo->prepare(
            "SELECT d.id, p.shape, p.gender FROM definitions d JOIN definition_ports p ON p.definition_id = d.id
             WHERE d.owner_id = ? AND d.source_definition_id = ? AND d.kind = 'cable'
               AND (SELECT COUNT(*) FROM definition_ports c WHERE c.definition_id = d.id) = 2
             ORDER BY d.id"
        );
        $st->execute([$ownerId, $sourceId]);
        $byCopy = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $byCopy[(int) $r['id']][] = $r;
        }
        foreach ($byCopy as $id => $ports) {
            if (self::portPairs($ports) === $want) {
                return $id;
            }
        }
        return null;
    }

    /**
     * ポートの（形、オス・メス）の組を、順によらない形にしたもの
     *
     * @param list<array<string,mixed>> $ports
     * @return list<string>
     */
    private static function portPairs(array $ports): array
    {
        $pairs = array_map(static fn (array $p): string => $p['shape'] . "\0" . $p['gender'], $ports);
        sort($pairs);
        return $pairs;
    }

    /**
     * 写しを作る。持ち主の行を FOR UPDATE で押さえ、数を確かめた後に、同じトランザクションの中で呼ぶ
     *
     * @throws SourceUnavailable
     */
    private function insertCopy(int $ownerId, int $sourceId): int
    {
        // 元の定義を、写しを作り終えるまでロックする（ロックの順は、自分の users の行 → 元の定義）。
        // 読んだ後に直された・消された・隠された元から、写しを作らない
        $source = $this->load($sourceId, true);
        if ($source === null || $source['hidden']) {
            throw new SourceUnavailable('元の定義がありません');
        }
        $id = $this->insert($ownerId, DefinitionDiff::inputOf($source), $sourceId, $source['version']);
        $this->pdo->prepare('UPDATE definitions SET import_count = import_count + 1 WHERE id = ?')->execute([$sourceId]);
        return $id;
    }

    /**
     * 持ち主の行をロックしてから数える。同じ人の同時の登録は、ここで順に並ぶ
     *
     * @throws TooManyDefinitions
     */
    private function lockOwnerUnderLimit(int $ownerId): void
    {
        $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
        if ($this->countByOwner($ownerId) >= self::MAX_PER_OWNER) {
            throw new TooManyDefinitions('定義の数が上限です');
        }
    }

    /** @param Input $input @return int 新しい定義の id */
    private function insert(int $ownerId, array $input, ?int $sourceId, ?int $sourceVersion, ?string $genericKey = null): int
    {
        $now = $this->now();
        $cols = ['owner_id', ...DefinitionInput::FIELDS, 'source_definition_id', 'source_version', 'generic_key', 'created_at', 'updated_at'];
        $values = [$ownerId, ...self::fieldValues($input), $sourceId, $sourceVersion, $genericKey, $now, $now];
        $this->pdo->prepare(sprintf(
            'INSERT INTO definitions (%s) VALUES (%s)',
            implode(', ', $cols),
            implode(', ', array_fill(0, count($cols), '?')),
        ))->execute($values);
        $id = (int) $this->pdo->lastInsertId();
        foreach ($input['ports'] as $i => $port) {
            $this->insertPort($id, $port['port_key'] ?? self::newPortKey(), $port, $i);
        }
        return $id;
    }

    /**
     * 内容を入れ替える。ポートは port_key で突き合わせ、行の id を保つ。
     * 入力の port_key が、いまの定義に無ければ、その port_key で行を足す（取り込みで使う）。
     * ポートの並びだけが違うときは、並びだけを保存し、版番号と updated_at は変えない。
     *
     * @param Input $input
     * @return Row
     * @throws VersionConflict 版番号が違う
     * @throws KindInUse 実物がある定義の種類を、ケーブルへ、またはケーブルから変える（何も書き換えない）
     * @throws PortInUse 消すポートが、結線で使われている（何も書き換えない）
     * @throws \OutOfBoundsException 定義が無い
     */
    public function replace(int $id, int $expectedVersion, array $input, ?int $sourceVersion = null): array
    {
        $this->transaction(function () use ($id, $expectedVersion, $input, $sourceVersion): void {
            // 最初の 2 つの文が、定義の行とポートの行の FOR UPDATE（load）。使っているかは、その後に読む（writeContent）
            $current = $this->load($id, true) ?? throw new \OutOfBoundsException('定義がありません');
            if ($current['version'] !== $expectedVersion) {
                throw new VersionConflict('版番号が違います');
            }
            // ケーブルの実物は配置図に置かないので、実物がある定義は、ケーブルとほかの種類の間では変えない。
            // 実物の数は、定義の行のロックの後に読む（実物を作る処理は、定義の行を FOR SHARE で押さえる）。場所の行はロックしない
            if ($current['kind'] !== $input['kind'] && in_array('cable', [$current['kind'], $input['kind']], true)
                && $this->items->countOfDefinition($id) > 0) {
                throw new KindInUse('実物があります');
            }
            if (self::content($current) !== self::content($input)) {
                $this->writeContent($id, $current, $input);
            } elseif (array_column($current['ports'], 'port_key') !== array_column($input['ports'], 'port_key')) {
                $this->writePositions($id, $input);
            }
            if ($sourceVersion !== null) {
                $this->pdo->prepare('UPDATE definitions SET source_version = ? WHERE id = ?')->execute([$sourceVersion, $id]);
            }
        });
        return $this->find($id) ?? throw new \OutOfBoundsException('定義がありません');
    }

    /**
     * 消す。実物があれば消さない。持ち主の確かめは、呼ぶ側がトランザクションの前に済ませる
     *
     * @return bool 消したか（無ければ false）
     * @throws DefinitionInUse その定義の実物がある（何も書き換えない）
     */
    public function delete(int $id): bool
    {
        return $this->transaction(function () use ($id): bool {
            // 最初の文で定義の行を押さえてから、実物があるかを読む。場所の行はロックしない
            $st = $this->pdo->prepare('SELECT id FROM definitions WHERE id = ? FOR UPDATE');
            $st->execute([$id]);
            if ($st->fetchColumn() === false) {
                return false;
            }
            if ($this->items->countOfDefinition($id) > 0) {
                throw new DefinitionInUse('実物があります');
            }
            // ポートは外部キーで一緒に消える。写しの source_definition_id は NULL になる
            $st = $this->pdo->prepare('DELETE FROM definitions WHERE id = ?');
            $st->execute([$id]);
            return $st->rowCount() > 0;
        });
    }

    /** その定義の実物の数（表示のため。ロックなしで読む） */
    public function itemCount(int $id): int
    {
        return $this->items->countOfDefinition($id);
    }

    public function countByOwner(int $ownerId): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ?');
        $st->execute([$ownerId]);
        return (int) $st->fetchColumn();
    }

    /** 持ち主の定義のすべて（隠されたものも）。新しい順 @return list<ListRow> */
    public function listByOwner(int $ownerId): array
    {
        $st = $this->pdo->prepare('SELECT ' . self::LIST_COLUMNS . ' FROM definitions d WHERE d.owner_id = ? ORDER BY d.updated_at DESC, d.id DESC');
        $st->execute([$ownerId]);
        return array_map(self::listRow(...), $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /**
     * 隠されていない定義を探す。語は、すべて「メーカー 型番 名前」に含まれること。
     * 並びは、汎用の定義が先。その後は、取り込まれた回数の多い順、新しい順。
     *
     * @param list<string> $words
     * @return array{rows:list<ListRow>, has_more:bool}
     */
    public function search(array $words, ?string $kind, int $page): array
    {
        $where = ['d.hidden_at IS NULL'];
        $params = [];
        if ($kind !== null) {
            $where[] = 'd.kind = ?';
            $params[] = $kind;
        }
        foreach ($words as $w) {
            $where[] = "CONCAT_WS(' ', d.maker, d.model, d.name) LIKE ? ESCAPE '!'";
            $params[] = '%' . strtr($w, ['!' => '!!', '%' => '!%', '_' => '!_']) . '%';
        }
        // LIMIT と OFFSET は整数にした値だけを埋め込む
        $limit = self::CATALOG_PAGE_SIZE + 1;
        $offset = (max(1, $page) - 1) * self::CATALOG_PAGE_SIZE;
        $st = $this->pdo->prepare(
            'SELECT ' . self::LIST_COLUMNS . ' FROM definitions d WHERE ' . implode(' AND ', $where)
            . ' ORDER BY (d.generic_key IS NULL), d.import_count DESC, d.updated_at DESC, d.id DESC LIMIT ' . (int) $limit . ' OFFSET ' . (int) $offset
        );
        $st->execute($params);
        $rows = array_map(self::listRow(...), $st->fetchAll(\PDO::FETCH_ASSOC));
        return ['rows' => array_slice($rows, 0, self::CATALOG_PAGE_SIZE), 'has_more' => count($rows) > self::CATALOG_PAGE_SIZE];
    }

    /**
     * 取り込み元の、いまの版番号と、汎用の定義か。無いもの、隠されたものは含めない
     *
     * @param list<int> $ids
     * @return array<int,array{version:int, generic:bool}> id → 版番号と、汎用の定義か
     */
    public function latestVersions(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $ids = array_values(array_unique($ids));
        $st = $this->pdo->prepare(sprintf(
            'SELECT id, version, generic_key FROM definitions WHERE hidden_at IS NULL AND id IN (%s)',
            implode(', ', array_fill(0, count($ids), '?')),
        ));
        $st->execute($ids);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(int) $r['id']] = ['version' => (int) $r['version'], 'generic' => $r['generic_key'] !== null];
        }
        return $out;
    }

    /**
     * 持ち主の定義のうち、それぞれの定義を取り込み元とするものの id
     *
     * @param list<int> $sourceIds
     * @return array<int,list<int>> 取り込み元の id → 写しの id（小さい順）
     */
    public function copyIdsOf(int $ownerId, array $sourceIds): array
    {
        if ($sourceIds === []) {
            return [];
        }
        $sourceIds = array_values(array_unique($sourceIds));
        $st = $this->pdo->prepare(sprintf(
            'SELECT source_definition_id, id FROM definitions WHERE owner_id = ? AND source_definition_id IN (%s) ORDER BY id',
            implode(', ', array_fill(0, count($sourceIds), '?')),
        ));
        $st->execute([$ownerId, ...$sourceIds]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(int) $r['source_definition_id']][] = (int) $r['id'];
        }
        return $out;
    }

    /**
     * それを取り込み元とする、隠されていない定義。新しい順に MAX_COPIES 件まで
     *
     * @return list<array{id:int, version:int, port_count:int, updated_at:string}>
     */
    public function copiesOf(int $sourceId): array
    {
        $st = $this->pdo->prepare(
            'SELECT d.id, d.version, d.updated_at, (SELECT COUNT(*) FROM definition_ports p WHERE p.definition_id = d.id) AS port_count
             FROM definitions d WHERE d.source_definition_id = ? AND d.hidden_at IS NULL
             ORDER BY d.updated_at DESC, d.id DESC LIMIT ' . (int) self::MAX_COPIES
        );
        $st->execute([$sourceId]);
        return array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'version' => (int) $r['version'],
            'port_count' => (int) $r['port_count'],
            'updated_at' => self::isoTime((string) $r['updated_at']),
        ], $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    /** @return Row|null */
    private function load(int $id, bool $forUpdate): ?array
    {
        $lock = $forUpdate ? ' FOR UPDATE' : '';
        $st = $this->pdo->prepare('SELECT * FROM definitions WHERE id = ?' . $lock);
        $st->execute([$id]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        if ($r === false) {
            return null;
        }
        $st = $this->pdo->prepare('SELECT id, port_key, label, shape, gender, standard, direction FROM definition_ports WHERE definition_id = ? ORDER BY position, id' . $lock);
        $st->execute([$id]);
        // 行の id は、結線がポートを指すために使う。定義の API の応答には出さない（DefinitionController::publicPorts）
        $ports = array_map(static fn (array $p): array => [
            'id' => (int) $p['id'],
            'port_key' => (string) $p['port_key'],
            'label' => (string) $p['label'],
            'shape' => (string) $p['shape'],
            'gender' => (string) $p['gender'],
            'standard' => (string) $p['standard'],
            'direction' => (string) $p['direction'],
        ], $st->fetchAll(\PDO::FETCH_ASSOC));

        $row = [
            'id' => (int) $r['id'],
            'owner_id' => (int) $r['owner_id'],
            'kind' => (string) $r['kind'],
            'maker' => (string) $r['maker'],
            'model' => (string) $r['model'],
            'name' => (string) $r['name'],
            'purchase_url' => $r['purchase_url'] === null ? null : (string) $r['purchase_url'],
            'manual_url' => $r['manual_url'] === null ? null : (string) $r['manual_url'],
            'memo' => (string) $r['memo'],
        ];
        foreach (DefinitionShape::SIZES as $f) {
            $row[$f] = $r[$f] === null ? null : (float) $r[$f];   // DECIMAL は文字列で返る
        }
        return $row + [
            'version' => (int) $r['version'],
            'source_definition_id' => $r['source_definition_id'] === null ? null : (int) $r['source_definition_id'],
            'source_version' => $r['source_version'] === null ? null : (int) $r['source_version'],
            'import_count' => (int) $r['import_count'],
            'hidden' => $r['hidden_at'] !== null,
            'generic' => $r['generic_key'] !== null,
            'updated_at' => self::isoTime((string) $r['updated_at']),
            'ports' => $ports,
        ];
    }

    /**
     * 内容を書き換える（PUT と取り込みの、両方が通る 1 か所）。replace のトランザクションの中で、
     * 定義の行とポートの行を FOR UPDATE で押さえた後（load($id, true) の後）に呼ぶ。
     * 消すポートが結線で使われていれば、何も書き換えずに PortInUse を投げる。
     *
     * @param Row $current
     * @param Input $input
     * @throws PortInUse
     */
    private function writeContent(int $id, array $current, array $input): void
    {
        $existing = array_flip(array_column($current['ports'], 'port_key'));
        $keep = [];
        foreach ($input['ports'] as $port) {
            if ($port['port_key'] !== null && isset($existing[$port['port_key']])) {
                $keep[$port['port_key']] = true;
            }
        }
        $gone = [];
        foreach ($current['ports'] as $p) {
            if (!isset($keep[$p['port_key']])) {
                $gone[] = $p;
            }
        }
        if ($gone !== []) {
            // ロックなしの読み。定義の行とポートの行のロックの後なので、作成中だった結線も見える
            $used = array_flip($this->connections->usedPortIds($id));
            $labels = array_values(array_map(
                static fn (array $p): string => $p['label'],
                array_filter($gone, static fn (array $p): bool => isset($used[$p['id']])),
            ));
            if ($labels !== []) {
                throw new PortInUse($labels);
            }
        }

        $sets = implode(', ', array_map(static fn (string $f): string => "$f = ?", DefinitionInput::FIELDS));
        $this->pdo->prepare("UPDATE definitions SET $sets, version = version + 1, updated_at = ? WHERE id = ?")
            ->execute([...self::fieldValues($input), $this->now(), $id]);

        $update = $this->pdo->prepare('UPDATE definition_ports SET label = ?, shape = ?, gender = ?, standard = ?, direction = ?, position = ? WHERE definition_id = ? AND port_key = ?');
        foreach ($input['ports'] as $i => $port) {
            $key = $port['port_key'];
            if ($key !== null && isset($keep[$key])) {
                $update->execute([$port['label'], $port['shape'], $port['gender'], $port['standard'], $port['direction'], $i, $id, $key]);
            }
        }
        if ($gone !== []) {
            $this->pdo->prepare(sprintf(
                'DELETE FROM definition_ports WHERE definition_id = ? AND port_key IN (%s)',
                implode(', ', array_fill(0, count($gone), '?')),
            ))->execute([$id, ...array_column($gone, 'port_key')]);
        }
        foreach ($input['ports'] as $i => $port) {
            $key = $port['port_key'];
            if ($key === null || !isset($existing[$key])) {
                $this->insertPort($id, $key ?? self::newPortKey(), $port, $i);
            }
        }
    }

    /**
     * 並びだけを保存する。内容が同じとき（port_key の集合が同じとき）に使う
     *
     * @param Input $input
     */
    private function writePositions(int $id, array $input): void
    {
        $st = $this->pdo->prepare('UPDATE definition_ports SET position = ? WHERE definition_id = ? AND port_key = ?');
        foreach ($input['ports'] as $i => $port) {
            $st->execute([$i, $id, $port['port_key']]);
        }
    }

    /** @param array{label:string, shape:string, gender:string, standard:string, direction:string} $port */
    private function insertPort(int $definitionId, string $key, array $port, int $position): void
    {
        $this->pdo->prepare('INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, direction, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$definitionId, $key, $port['label'], $port['shape'], $port['gender'], $port['standard'], $port['direction'], $position]);
    }

    /**
     * 版番号を進めるかを決める内容。FIELDS の値と、ポートの port_key・属性。
     * ポートの並びは含めない（port_key の順に並べ直して比べる）
     *
     * @param array<string,mixed> $d Row か Input
     * @return array<string,mixed>
     */
    private static function content(array $d): array
    {
        $out = [];
        foreach (DefinitionInput::FIELDS as $f) {
            $v = $d[$f];
            $out[$f] = in_array($f, DefinitionShape::SIZES, true) && $v !== null ? (float) $v : $v;
        }
        $ports = array_map(static function (array $p): array {
            $c = ['port_key' => $p['port_key']];
            foreach (DefinitionShape::PORT_ATTRS as $a) {
                $c[$a] = $p[$a];
            }
            return $c;
        }, $d['ports']);
        // 新しいポート（port_key が null）は、いまの定義には無いので、どの順でも内容は違うと分かる
        usort($ports, static fn (array $a, array $b): int => strcmp((string) $a['port_key'], (string) $b['port_key']));
        $out['ports'] = $ports;
        return $out;
    }

    /** @param Input $input @return list<mixed> FIELDS の順の値 */
    private static function fieldValues(array $input): array
    {
        return array_map(static fn (string $f): mixed => $input[$f], DefinitionInput::FIELDS);
    }

    /** @param array<string,mixed> $r @return ListRow */
    private static function listRow(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'owner_id' => (int) $r['owner_id'],
            'kind' => (string) $r['kind'],
            'maker' => (string) $r['maker'],
            'model' => (string) $r['model'],
            'name' => (string) $r['name'],
            'version' => (int) $r['version'],
            'source_definition_id' => $r['source_definition_id'] === null ? null : (int) $r['source_definition_id'],
            'source_version' => $r['source_version'] === null ? null : (int) $r['source_version'],
            'import_count' => (int) $r['import_count'],
            'hidden' => $r['hidden_at'] !== null,
            'generic' => $r['generic_key'] !== null,
            'updated_at' => self::isoTime((string) $r['updated_at']),
            'port_count' => (int) $r['port_count'],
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

    private static function newPortKey(): string
    {
        return bin2hex(random_bytes(8));
    }
}
