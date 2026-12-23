<?php
declare(strict_types=1);

namespace App\Definitions;

/**
 * 定義とポートのテーブルの読み書き。HTTP のことは知らない。
 *
 * @phpstan-import-type Input from DefinitionInput
 * @phpstan-type RowPort array{port_key:string, label:string, shape:string, gender:string, standard:string}
 * @phpstan-type Row array{id:int, owner_id:int, kind:string, maker:string, model:string, name:string, purchase_url:?string, manual_url:?string, memo:string, width_cm:?float, depth_cm:?float, height_cm:?float, cable_length_cm:?float, version:int, source_definition_id:?int, source_version:?int, import_count:int, hidden:bool, updated_at:string, ports:list<RowPort>}
 * @phpstan-type ListRow array{id:int, owner_id:int, kind:string, maker:string, model:string, name:string, version:int, source_definition_id:?int, source_version:?int, import_count:int, hidden:bool, updated_at:string, port_count:int}
 */
final class Definitions
{
    public const MAX_PER_OWNER = 500;
    public const CATALOG_PAGE_SIZE = 30;
    public const MAX_COPIES = 50;

    private const SIZES = ['width_cm', 'depth_cm', 'height_cm', 'cable_length_cm'];
    private const PORT_ATTRS = ['label', 'shape', 'gender', 'standard'];

    /** 一覧に使う列（ポートの数を含む） */
    private const LIST_COLUMNS = 'd.id, d.owner_id, d.kind, d.maker, d.model, d.name, d.version, d.source_definition_id, d.source_version,
        d.import_count, d.hidden_at, d.updated_at,
        (SELECT COUNT(*) FROM definition_ports p WHERE p.definition_id = d.id) AS port_count';

    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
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
     * @throws SourceUnavailable 元の定義（$sourceId）が、無い、または隠されている
     */
    public function create(int $ownerId, array $input, ?int $sourceId = null, ?int $sourceVersion = null): int
    {
        return $this->transaction(function () use ($ownerId, $input, $sourceId, $sourceVersion): int {
            // 持ち主の行をロックしてから数える。同じ人の同時の登録は、ここで順に並ぶ
            $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$ownerId]);
            if ($this->countByOwner($ownerId) >= self::MAX_PER_OWNER) {
                throw new TooManyDefinitions('定義の数が上限です');
            }
            if ($sourceId !== null) {
                // 元の定義を、写しを作り終えるまでロックする（ロックの順は、自分の users の行 → 元の定義）。
                // 読んだ後に消された・隠された元から、写しを作らない
                $st = $this->pdo->prepare('SELECT hidden_at FROM definitions WHERE id = ? FOR UPDATE');
                $st->execute([$sourceId]);
                $source = $st->fetch(\PDO::FETCH_ASSOC);
                if ($source === false || $source['hidden_at'] !== null) {
                    throw new SourceUnavailable('元の定義がありません');
                }
            }
            $now = $this->now();
            $cols = ['owner_id', ...DefinitionInput::FIELDS, 'source_definition_id', 'source_version', 'created_at', 'updated_at'];
            $values = [$ownerId, ...self::fieldValues($input), $sourceId, $sourceVersion, $now, $now];
            $this->pdo->prepare(sprintf(
                'INSERT INTO definitions (%s) VALUES (%s)',
                implode(', ', $cols),
                implode(', ', array_fill(0, count($cols), '?')),
            ))->execute($values);
            $id = (int) $this->pdo->lastInsertId();
            foreach ($input['ports'] as $i => $port) {
                $this->insertPort($id, $port['port_key'] ?? self::newPortKey(), $port, $i);
            }
            if ($sourceId !== null) {
                $this->pdo->prepare('UPDATE definitions SET import_count = import_count + 1 WHERE id = ?')->execute([$sourceId]);
            }
            return $id;
        });
    }

    /**
     * 内容を入れ替える。ポートは port_key で突き合わせ、行の id を保つ。
     * 入力の port_key が、いまの定義に無ければ、その port_key で行を足す（取り込みで使う）。
     *
     * @param Input $input
     * @return Row
     * @throws VersionConflict 版番号が違う
     * @throws \OutOfBoundsException 定義が無い
     */
    public function replace(int $id, int $expectedVersion, array $input, ?int $sourceVersion = null): array
    {
        $this->transaction(function () use ($id, $expectedVersion, $input, $sourceVersion): void {
            $current = $this->load($id, true) ?? throw new \OutOfBoundsException('定義がありません');
            if ($current['version'] !== $expectedVersion) {
                throw new VersionConflict('版番号が違います');
            }
            if (self::content($current) !== self::content($input)) {
                $this->writeContent($id, $current, $input);
            }
            if ($sourceVersion !== null) {
                $this->pdo->prepare('UPDATE definitions SET source_version = ? WHERE id = ?')->execute([$sourceVersion, $id]);
            }
        });
        return $this->find($id) ?? throw new \OutOfBoundsException('定義がありません');
    }

    /** @return bool 消したか */
    public function delete(int $id): bool
    {
        // ポートは外部キーで一緒に消える。写しの source_definition_id は NULL になる
        $st = $this->pdo->prepare('DELETE FROM definitions WHERE id = ?');
        $st->execute([$id]);
        return $st->rowCount() > 0;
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
            . ' ORDER BY d.import_count DESC, d.updated_at DESC, d.id DESC LIMIT ' . (int) $limit . ' OFFSET ' . (int) $offset
        );
        $st->execute($params);
        $rows = array_map(self::listRow(...), $st->fetchAll(\PDO::FETCH_ASSOC));
        return ['rows' => array_slice($rows, 0, self::CATALOG_PAGE_SIZE), 'has_more' => count($rows) > self::CATALOG_PAGE_SIZE];
    }

    /**
     * 取り込み元の、いまの版番号。無いもの、隠されたものは含めない
     *
     * @param list<int> $ids
     * @return array<int,int> id → 版番号
     */
    public function latestVersions(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $ids = array_values(array_unique($ids));
        $st = $this->pdo->prepare(sprintf(
            'SELECT id, version FROM definitions WHERE hidden_at IS NULL AND id IN (%s)',
            implode(', ', array_fill(0, count($ids), '?')),
        ));
        $st->execute($ids);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(int) $r['id']] = (int) $r['version'];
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
        $st = $this->pdo->prepare('SELECT port_key, label, shape, gender, standard FROM definition_ports WHERE definition_id = ? ORDER BY position, id' . $lock);
        $st->execute([$id]);
        $ports = array_map(static fn (array $p): array => [
            'port_key' => (string) $p['port_key'],
            'label' => (string) $p['label'],
            'shape' => (string) $p['shape'],
            'gender' => (string) $p['gender'],
            'standard' => (string) $p['standard'],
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
        foreach (self::SIZES as $f) {
            $row[$f] = $r[$f] === null ? null : (float) $r[$f];   // DECIMAL は文字列で返る
        }
        return $row + [
            'version' => (int) $r['version'],
            'source_definition_id' => $r['source_definition_id'] === null ? null : (int) $r['source_definition_id'],
            'source_version' => $r['source_version'] === null ? null : (int) $r['source_version'],
            'import_count' => (int) $r['import_count'],
            'hidden' => $r['hidden_at'] !== null,
            'updated_at' => self::isoTime((string) $r['updated_at']),
            'ports' => $ports,
        ];
    }

    /** @param Row $current @param Input $input */
    private function writeContent(int $id, array $current, array $input): void
    {
        $sets = implode(', ', array_map(static fn (string $f): string => "$f = ?", DefinitionInput::FIELDS));
        $this->pdo->prepare("UPDATE definitions SET $sets, version = version + 1, updated_at = ? WHERE id = ?")
            ->execute([...self::fieldValues($input), $this->now(), $id]);

        $existing = array_flip(array_column($current['ports'], 'port_key'));
        $keep = [];
        $update = $this->pdo->prepare('UPDATE definition_ports SET label = ?, shape = ?, gender = ?, standard = ?, position = ? WHERE definition_id = ? AND port_key = ?');
        foreach ($input['ports'] as $i => $port) {
            $key = $port['port_key'];
            if ($key !== null && isset($existing[$key])) {
                $update->execute([$port['label'], $port['shape'], $port['gender'], $port['standard'], $i, $id, $key]);
                $keep[$key] = true;
            }
        }
        $gone = array_values(array_filter(array_keys($existing), static fn (int|string $k): bool => !isset($keep[(string) $k])));
        if ($gone !== []) {
            $this->pdo->prepare(sprintf(
                'DELETE FROM definition_ports WHERE definition_id = ? AND port_key IN (%s)',
                implode(', ', array_fill(0, count($gone), '?')),
            ))->execute([$id, ...array_map('strval', $gone)]);
        }
        foreach ($input['ports'] as $i => $port) {
            $key = $port['port_key'];
            if ($key === null || !isset($existing[$key])) {
                $this->insertPort($id, $key ?? self::newPortKey(), $port, $i);
            }
        }
    }

    /** @param array{label:string, shape:string, gender:string, standard:string} $port */
    private function insertPort(int $definitionId, string $key, array $port, int $position): void
    {
        $this->pdo->prepare('INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, position) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$definitionId, $key, $port['label'], $port['shape'], $port['gender'], $port['standard'], $position]);
    }

    /**
     * 版番号を進めるかを決める内容。FIELDS の値と、ポートの並び・port_key・4 つの属性
     *
     * @param array<string,mixed> $d Row か Input
     * @return array<string,mixed>
     */
    private static function content(array $d): array
    {
        $out = [];
        foreach (DefinitionInput::FIELDS as $f) {
            $v = $d[$f];
            $out[$f] = in_array($f, self::SIZES, true) && $v !== null ? (float) $v : $v;
        }
        $out['ports'] = array_map(static function (array $p): array {
            $c = ['port_key' => $p['port_key']];
            foreach (self::PORT_ATTRS as $a) {
                $c[$a] = $p[$a];
            }
            return $c;
        }, $d['ports']);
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
