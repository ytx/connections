<?php
declare(strict_types=1);

namespace Tests\Places;

use PHPUnit\Framework\TestCase;
use Tests\Auth\AuthDb;
use Tests\TestDb;

/** 場所、実物、結線のテーブル。実物と結線の API はまだ無いので、行は SQL で直接入れる */
final class PlaceTablesTest extends TestCase
{
    private const T = '2026-01-01 00:00:00';

    private \PDO $pdo;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    private function insert(string $table, array $cols): int
    {
        $this->pdo->prepare(sprintf(
            'INSERT INTO %s (%s) VALUES (%s)',
            $table,
            implode(', ', array_keys($cols)),
            implode(', ', array_fill(0, count($cols), '?')),
        ))->execute(array_values($cols));
        return (int) $this->pdo->lastInsertId();
    }

    private function addUser(string $sub): int
    {
        return $this->insert('users', [
            'google_sub' => $sub, 'email' => $sub . '@example.com', 'name' => $sub, 'created_at' => self::T, 'last_login_at' => self::T,
        ]);
    }

    private function addDefinition(int $owner): int
    {
        return $this->insert('definitions', [
            'owner_id' => $owner, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'Dock', 'memo' => '',
            'created_at' => self::T, 'updated_at' => self::T,
        ]);
    }

    private function addPort(int $definition, string $key): int
    {
        return $this->insert('definition_ports', [
            'definition_id' => $definition, 'port_key' => $key, 'label' => 'USB', 'shape' => 'usb-c',
            'gender' => 'female', 'standard' => '', 'position' => 0,
        ]);
    }

    private function addPlace(int $owner): int
    {
        return $this->insert('places', ['owner_id' => $owner, 'name' => '自宅', 'created_at' => self::T, 'updated_at' => self::T]);
    }

    private function addItem(int $place, int $definition): int
    {
        return $this->insert('items', [
            'place_id' => $place, 'definition_id' => $definition, 'name' => null,
            'cable_length_cm' => null, 'created_at' => self::T, 'updated_at' => self::T,
        ]);
    }

    private function connect(int $place, int $aItem, int $aPort, int $bItem, int $bPort): int
    {
        return $this->insert('connections', [
            'place_id' => $place, 'a_item_id' => $aItem, 'a_port_id' => $aPort, 'b_item_id' => $bItem, 'b_port_id' => $bPort,
            'created_at' => self::T,
        ]);
    }

    private function rows(string $table): int
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
    }

    /**
     * 2 つの実物（それぞれポート 2 個）と、その間の結線 1 つ
     *
     * @return array{user:int, place:int, defA:int, defB:int, itemA:int, itemB:int, a1:int, a2:int, b1:int, b2:int}
     */
    private function fixture(string $sub = 'a'): array
    {
        $user = $this->addUser($sub);
        $place = $this->addPlace($user);
        $defA = $this->addDefinition($user);
        $defB = $this->addDefinition($user);
        $a1 = $this->addPort($defA, 'aaaaaaaaaaaaaaa1');
        $a2 = $this->addPort($defA, 'aaaaaaaaaaaaaaa2');
        $b1 = $this->addPort($defB, 'bbbbbbbbbbbbbbb1');
        $b2 = $this->addPort($defB, 'bbbbbbbbbbbbbbb2');
        $itemA = $this->addItem($place, $defA);
        $itemB = $this->addItem($place, $defB);
        $this->connect($place, $itemA, $a1, $itemB, $b1);
        return compact('user', 'place', 'defA', 'defB', 'itemA', 'itemB', 'a1', 'a2', 'b1', 'b2');
    }

    /** @return array<string,string> 索引の名前 → 列（並び順に , で） */
    private function indexes(string $table): array
    {
        $st = $this->pdo->prepare(
            'SELECT index_name AS index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols, MAX(non_unique) AS non_unique
             FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? GROUP BY index_name'
        );
        $st->execute([$table]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(string) $r['index_name']] = ((int) $r['non_unique'] === 0 ? 'UNIQUE ' : '') . $r['cols'];
        }
        return $out;
    }

    /** @return array<string,string> 外部キーの名前 → "列 > 先のテーブル.列 削除の規則" */
    private function foreignKeys(string $table): array
    {
        $st = $this->pdo->prepare(
            'SELECT k.constraint_name AS constraint_name, k.column_name AS column_name, k.referenced_table_name AS referenced_table_name,
                    k.referenced_column_name AS referenced_column_name, r.delete_rule AS delete_rule
             FROM information_schema.key_column_usage k
             JOIN information_schema.referential_constraints r
               ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name
             WHERE k.table_schema = DATABASE() AND k.table_name = ? AND k.referenced_table_name IS NOT NULL'
        );
        $st->execute([$table]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(string) $r['constraint_name']] = sprintf(
                '%s > %s.%s %s',
                $r['column_name'],
                $r['referenced_table_name'],
                $r['referenced_column_name'],
                $r['delete_rule'],
            );
        }
        ksort($out);
        return $out;
    }

    public function testTablesExist(): void
    {
        foreach (['places', 'items', 'connections'] as $t) {
            $this->assertTrue(TestDb::tableExists($this->pdo, $t), $t);
        }
    }

    public function testPlacesKeys(): void
    {
        $ix = $this->indexes('places');
        $this->assertSame('owner_id', $ix['ix_places_owner'] ?? null);
        $this->assertSame(['fk_places_owner' => 'owner_id > users.id CASCADE'], $this->foreignKeys('places'));
    }

    public function testItemsKeys(): void
    {
        $ix = $this->indexes('items');
        $this->assertSame('place_id', $ix['ix_items_place'] ?? null);
        $this->assertSame('definition_id', $ix['ix_items_definition'] ?? null);
        $this->assertSame([
            'fk_items_definition' => 'definition_id > definitions.id CASCADE',
            'fk_items_place' => 'place_id > places.id CASCADE',
            'fk_items_room' => 'room_id > rooms.id SET NULL',   // 区切り 6（PlanTablesTest）
        ], $this->foreignKeys('items'));
    }

    public function testConnectionsKeys(): void
    {
        $ix = $this->indexes('connections');
        $this->assertSame('UNIQUE a_item_id,a_port_id', $ix['uq_connections_a'] ?? null);
        $this->assertSame('UNIQUE b_item_id,b_port_id', $ix['uq_connections_b'] ?? null);
        $this->assertSame('place_id', $ix['ix_connections_place'] ?? null);
        $this->assertSame([
            'fk_connections_a_item' => 'a_item_id > items.id CASCADE',
            'fk_connections_a_port' => 'a_port_id > definition_ports.id CASCADE',
            'fk_connections_b_item' => 'b_item_id > items.id CASCADE',
            'fk_connections_b_port' => 'b_port_id > definition_ports.id CASCADE',
            'fk_connections_place' => 'place_id > places.id CASCADE',
        ], $this->foreignKeys('connections'));
    }

    public function testColumnTypes(): void
    {
        $st = $this->pdo->prepare(
            'SELECT table_name AS t, column_name AS c, column_type AS type, is_nullable AS n
             FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN (?, ?, ?)'
        );
        $st->execute(['places', 'items', 'connections']);
        $cols = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $cols["{$r['t']}.{$r['c']}"] = strtolower((string) $r['type']) . ($r['n'] === 'YES' ? ' null' : '');
        }
        $this->assertSame('varchar(60)', $cols['places.name']);
        $this->assertSame('varchar(100) null', $cols['items.name']);
        // 結線図での位置は diagram_items にある（区切り 7 の 0017 で、items の列を消した）
        $this->assertArrayNotHasKey('items.diagram_x', $cols);
        $this->assertArrayNotHasKey('items.diagram_y', $cols);
        $this->assertSame('decimal(5,1) null', $cols['items.cable_length_cm']);
        $this->assertSame('bigint unsigned', $cols['connections.a_port_id']);
        $this->assertArrayNotHasKey('items.owner_id', $cols); // 持ち主は、場所の持ち主で決まる
        $this->assertArrayNotHasKey('connections.updated_at', $cols);
    }

    public function testDeletingUserDeletesPlacesItemsAndConnections(): void
    {
        $f = $this->fixture('a');
        $other = $this->fixture('b');
        $this->pdo->exec('DELETE FROM users WHERE id = ' . $f['user']);
        $this->assertSame(1, $this->rows('places'));
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(1, $this->rows('connections'));
        $this->assertSame($other['place'], (int) $this->pdo->query('SELECT place_id FROM connections')->fetchColumn());
    }

    public function testDeletingPlaceDeletesItemsAndConnections(): void
    {
        $f = $this->fixture();
        $this->pdo->exec('DELETE FROM places WHERE id = ' . $f['place']);
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame(2, $this->rows('definitions'));
    }

    public function testDeletingDefinitionDeletesItsItemsAndTheirConnections(): void
    {
        $f = $this->fixture();
        $itemC = $this->addItem($f['place'], $f['defB']);
        $this->connect($f['place'], $f['itemB'], $f['b2'], $itemC, $f['b1']);
        $this->assertSame(2, $this->rows('connections'));
        // defA を消す：itemA と、itemA の結線が消える。itemB と itemC の結線は残る
        $this->pdo->exec('DELETE FROM definitions WHERE id = ' . $f['defA']);
        $this->assertSame([$f['itemB'], $itemC], array_map('intval', $this->pdo->query('SELECT id FROM items ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN)));
        $row = $this->pdo->query('SELECT a_item_id, b_item_id FROM connections')->fetchAll(\PDO::FETCH_ASSOC);
        $this->assertCount(1, $row);
        $this->assertSame([$f['itemB'], $itemC], [(int) $row[0]['a_item_id'], (int) $row[0]['b_item_id']]);
    }

    public function testDeletingPortRowDeletesItsConnections(): void
    {
        $f = $this->fixture();
        $this->connect($f['place'], $f['itemA'], $f['a2'], $f['itemB'], $f['b2']);
        // b 側のポートの行を消す：そのポートの結線だけが消え、実物は残る
        $this->pdo->exec('DELETE FROM definition_ports WHERE id = ' . $f['b2']);
        $this->assertSame(2, $this->rows('items'));
        $row = $this->pdo->query('SELECT a_port_id, b_port_id FROM connections')->fetchAll(\PDO::FETCH_ASSOC);
        $this->assertSame([[(string) $f['a1'], (string) $f['b1']]], array_map(fn (array $r): array => [(string) $r['a_port_id'], (string) $r['b_port_id']], $row));
        // a 側のポートの行を消しても、同じ
        $this->pdo->exec('DELETE FROM definition_ports WHERE id = ' . $f['a1']);
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testEachEndIsUnique(): void
    {
        $f = $this->fixture();
        $itemC = $this->addItem($f['place'], $f['defB']);
        // a の端（itemA の a1）は、すでに使っている
        try {
            $this->connect($f['place'], $f['itemA'], $f['a1'], $itemC, $f['b2']);
            $this->fail('a の端の重なりが入った');
        } catch (\PDOException $e) {
            $this->assertSame('23000', $e->getCode());
        }
        // b の端（itemB の b1）も
        $this->expectException(\PDOException::class);
        $this->connect($f['place'], $itemC, $f['b2'], $f['itemB'], $f['b1']);
    }
}
