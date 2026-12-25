<?php
declare(strict_types=1);

namespace Tests\Places;

use PHPUnit\Framework\TestCase;
use Tests\Auth\AuthDb;
use Tests\TestDb;

/** 配置図のテーブル（部屋、家具）と、実物に足した配置の列。行は SQL で直接入れる */
final class PlanTablesTest extends TestCase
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

    /** @param array<string,mixed> $cols */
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

    private function rows(string $table): int
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
    }

    /**
     * 利用者、場所、定義（ポート 1 個）、実物 2 個と結線 1 本、部屋 1 つ（家具 2 個）。実物 1 個は部屋に置く
     *
     * @return array{user:int, place:int, room:int, placed:int, loose:int}
     */
    private function fixture(string $sub = 'a'): array
    {
        $user = $this->insert('users', [
            'google_sub' => $sub, 'email' => $sub . '@example.com', 'name' => $sub, 'created_at' => self::T, 'last_login_at' => self::T,
        ]);
        $place = $this->insert('places', ['owner_id' => $user, 'name' => '自宅', 'created_at' => self::T, 'updated_at' => self::T]);
        $def = $this->insert('definitions', [
            'owner_id' => $user, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'Dock', 'memo' => '',
            'created_at' => self::T, 'updated_at' => self::T,
        ]);
        $p1 = $this->insert('definition_ports', [
            'definition_id' => $def, 'port_key' => 'aaaaaaaaaaaaaaa1', 'label' => 'USB', 'shape' => 'usb-c', 'gender' => 'female', 'standard' => '', 'position' => 0,
        ]);
        $room = $this->insert('rooms', [
            'place_id' => $place, 'name' => '書斎', 'width_cm' => 400, 'depth_cm' => 300, 'created_at' => self::T, 'updated_at' => self::T,
        ]);
        foreach (['机', '棚'] as $name) {
            $this->insert('furniture', [
                'room_id' => $room, 'name' => $name, 'x_cm' => 0, 'y_cm' => 0, 'width_cm' => 120, 'depth_cm' => 60,
                'created_at' => self::T, 'updated_at' => self::T,
            ]);
        }
        $placed = $this->insert('items', [
            'place_id' => $place, 'definition_id' => $def, 'name' => null, 'diagram_x' => 0, 'diagram_y' => 0, 'cable_length_cm' => null,
            'room_id' => $room, 'plan_x_cm' => 100, 'plan_y_cm' => 50, 'rotation' => 90, 'height_cm' => '72.5',
            'created_at' => self::T, 'updated_at' => self::T,
        ]);
        // 配置の列を省いた実物（区切り 5 の INSERT と同じ形）
        $loose = $this->insert('items', [
            'place_id' => $place, 'definition_id' => $def, 'name' => null, 'diagram_x' => 0, 'diagram_y' => 0, 'cable_length_cm' => null,
            'created_at' => self::T, 'updated_at' => self::T,
        ]);
        $this->insert('connections', [
            'place_id' => $place, 'a_item_id' => $placed, 'a_port_id' => $p1, 'b_item_id' => $loose, 'b_port_id' => $p1, 'created_at' => self::T,
        ]);
        return compact('user', 'place', 'room', 'placed', 'loose');
    }

    /** @return array<string,string> 索引の名前 → 列 */
    private function indexes(string $table): array
    {
        $st = $this->pdo->prepare(
            'SELECT index_name AS index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols
             FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? GROUP BY index_name'
        );
        $st->execute([$table]);
        $out = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $out[(string) $r['index_name']] = (string) $r['cols'];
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

    /** @return array<string,string> "テーブル.列" → "型[ null][ default 値]" */
    private function columns(): array
    {
        $st = $this->pdo->query(
            "SELECT table_name AS t, column_name AS c, column_type AS type, is_nullable AS n, column_default AS d
             FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN ('rooms', 'furniture', 'items')"
        );
        $cols = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $cols["{$r['t']}.{$r['c']}"] = strtolower((string) $r['type']) . ($r['n'] === 'YES' ? ' null' : '')
                . ($r['d'] === null ? '' : ' default ' . $r['d']);
        }
        return $cols;
    }

    public function testTablesExist(): void
    {
        foreach (['rooms', 'furniture'] as $t) {
            $this->assertTrue(TestDb::tableExists($this->pdo, $t), $t);
        }
    }

    public function testColumnTypes(): void
    {
        $cols = $this->columns();
        $this->assertSame('bigint unsigned', $cols['rooms.id']);
        $this->assertSame('bigint unsigned', $cols['rooms.place_id']);
        $this->assertSame('varchar(60)', $cols['rooms.name']);
        $this->assertSame('int', $cols['rooms.width_cm']);
        $this->assertSame('int', $cols['rooms.depth_cm']);
        $this->assertSame('datetime', $cols['rooms.created_at']);
        $this->assertSame('datetime', $cols['rooms.updated_at']);

        $this->assertSame('bigint unsigned', $cols['furniture.id']);
        $this->assertSame('bigint unsigned', $cols['furniture.room_id']);
        $this->assertSame('varchar(60)', $cols['furniture.name']);
        foreach (['x_cm', 'y_cm', 'width_cm', 'depth_cm'] as $c) {
            $this->assertSame('int', $cols["furniture.$c"], $c);
        }
        $this->assertSame('datetime', $cols['furniture.created_at']);
        $this->assertSame('datetime', $cols['furniture.updated_at']);

        $this->assertSame('bigint unsigned null', $cols['items.room_id']);
        $this->assertSame('int null', $cols['items.plan_x_cm']);
        $this->assertSame('int null', $cols['items.plan_y_cm']);
        $this->assertSame('smallint default 0', $cols['items.rotation']);
        $this->assertSame('decimal(5,1) null', $cols['items.height_cm']);
        // 家具の列は持たない（家具の上かどうかは、位置から求める）
        $this->assertArrayNotHasKey('items.furniture_id', $cols);
    }

    public function testKeys(): void
    {
        $this->assertSame('place_id', $this->indexes('rooms')['ix_rooms_place'] ?? null);
        $this->assertSame(['fk_rooms_place' => 'place_id > places.id CASCADE'], $this->foreignKeys('rooms'));
        $this->assertSame('room_id', $this->indexes('furniture')['ix_furniture_room'] ?? null);
        $this->assertSame(['fk_furniture_room' => 'room_id > rooms.id CASCADE'], $this->foreignKeys('furniture'));
        $this->assertSame('room_id', $this->indexes('items')['ix_items_room'] ?? null);
        $this->assertSame([
            'fk_items_definition' => 'definition_id > definitions.id CASCADE',
            'fk_items_place' => 'place_id > places.id CASCADE',
            'fk_items_room' => 'room_id > rooms.id SET NULL',
        ], $this->foreignKeys('items'));
    }

    public function testItemDefaults(): void
    {
        $f = $this->fixture();
        $row = $this->pdo->query('SELECT room_id, plan_x_cm, plan_y_cm, rotation, height_cm FROM items WHERE id = ' . $f['loose'])->fetch(\PDO::FETCH_ASSOC);
        $this->assertSame(['room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null], $row);
    }

    public function testDeletingPlaceDeletesRoomsAndFurniture(): void
    {
        $f = $this->fixture('a');
        $this->fixture('b');
        $this->pdo->exec('DELETE FROM places WHERE id = ' . $f['place']);
        $this->assertSame(1, $this->rows('rooms'));
        $this->assertSame(2, $this->rows('furniture'));
        $this->assertSame(2, $this->rows('items'));
    }

    public function testDeletingRoomDeletesFurnitureAndUnplacesItems(): void
    {
        $f = $this->fixture('a');
        $other = $this->fixture('b');
        $this->pdo->exec('DELETE FROM rooms WHERE id = ' . $f['room']);
        $this->assertSame(1, $this->rows('rooms'));
        $this->assertSame(2, $this->rows('furniture'));
        // 実物と結線は残る。部屋の実物は「置いていない」に戻る
        $this->assertSame(4, $this->rows('items'));
        $this->assertSame(2, $this->rows('connections'));
        $this->assertNull($this->pdo->query('SELECT room_id FROM items WHERE id = ' . $f['placed'])->fetchColumn());
        // ほかの人の部屋の実物は、そのまま
        $this->assertSame($other['room'], (int) $this->pdo->query('SELECT room_id FROM items WHERE id = ' . $other['placed'])->fetchColumn());
    }

    public function testDeletingUserDeletesEverything(): void
    {
        $f = $this->fixture('a');
        $this->fixture('b');
        $this->pdo->exec('DELETE FROM users WHERE id = ' . $f['user']);
        $this->assertSame(1, $this->rows('rooms'));
        $this->assertSame(2, $this->rows('furniture'));
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(1, $this->rows('connections'));
    }
}
