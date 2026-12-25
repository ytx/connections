<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Migrator;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

/**
 * 結線図のテーブルを作り、区切り 6 までの場所を移す SQL（0013〜0016）と、items の古い列を消す SQL（0017）。
 * 0012 までを適用した DB に、行を直接入れてから、0013〜0016 を適用する。
 * 本物の migrations のフォルダから、番号を選んで一時のフォルダに写し、そこを Migrator に渡す
 * （後の区切りの SQL が増えても、このテストが見るのは 0016 まで）
 */
final class DiagramMigrationTest extends TestCase
{
    private const SOURCE = __DIR__ . '/../../migrations';

    private \PDO $pdo;
    private string $dir;

    protected function setUp(): void
    {
        $this->pdo = TestDb::connect();
        TestDb::dropAll($this->pdo);
        $this->dir = sys_get_temp_dir() . '/diagram-migration-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->dir . '/*') ?: [] as $f) {
            unlink($f);
        }
        rmdir($this->dir);
        TestDb::dropAll($this->pdo);
    }

    /** 本物の SQL のうち、番号が $from〜$to のものを、一時のフォルダに写す @return list<string> 写したファイル名 */
    private function copy(int $from, int $to): array
    {
        $names = [];
        foreach (glob(self::SOURCE . '/*.sql') ?: [] as $path) {
            $name = basename($path);
            $version = (int) substr($name, 0, 4);
            if ($version >= $from && $version <= $to) {
                copy($path, $this->dir . '/' . $name);
                $names[] = $name;
            }
        }
        sort($names);
        return $names;
    }

    private function migrator(): Migrator
    {
        return new Migrator($this->pdo, $this->dir, 0);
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

    /**
     * 場所 4 つ：実物 0 個／機器 2 とケーブル 1（結線 2 本）／実物 1 個／ケーブルの実物 1 本だけ（結線なし）。場所ごとに時刻を変える
     *
     * @return array{empty:int, wired:int, single:int, cableOnly:int}
     */
    private function fixture(): array
    {
        $t = '2026-01-01 00:00:00';
        $user = $this->insert('users', [
            'google_sub' => 'a', 'email' => 'a@example.com', 'name' => 'a', 'created_at' => $t, 'last_login_at' => $t,
        ]);
        $device = $this->insert('definitions', [
            'owner_id' => $user, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'TV', 'memo' => '', 'created_at' => $t, 'updated_at' => $t,
        ]);
        $cable = $this->insert('definitions', [
            'owner_id' => $user, 'kind' => 'cable', 'maker' => '', 'model' => '', 'name' => 'HDMI', 'memo' => '', 'created_at' => $t, 'updated_at' => $t,
        ]);
        $dPort = $this->insert('definition_ports', [
            'definition_id' => $device, 'port_key' => 'aaaaaaaaaaaaaaa1', 'label' => 'HDMI', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'position' => 0,
        ]);
        $cPorts = [];
        foreach (['aaaaaaaaaaaaaab1', 'aaaaaaaaaaaaaab2'] as $i => $key) {
            $cPorts[] = $this->insert('definition_ports', [
                'definition_id' => $cable, 'port_key' => $key, 'label' => "端 $i", 'shape' => 'hdmi', 'gender' => 'male', 'standard' => '', 'position' => $i,
            ]);
        }
        $place = fn (string $name, string $created, string $updated): int => $this->insert('places', [
            'owner_id' => $user, 'name' => $name, 'created_at' => $created, 'updated_at' => $updated,
        ]);
        $item = fn (int $placeId, int $defId, int $x, int $y): int => $this->insert('items', [
            'place_id' => $placeId, 'definition_id' => $defId, 'name' => null, 'diagram_x' => $x, 'diagram_y' => $y,
            'cable_length_cm' => null, 'created_at' => $t, 'updated_at' => $t,
        ]);

        $empty = $place('空', '2026-02-01 01:02:03', '2026-02-03 04:05:06');
        $wired = $place('居間', '2026-03-01 00:00:00', '2026-03-09 12:00:00');
        $single = $place('書斎', '2026-04-01 00:00:00', '2026-04-01 00:00:00');
        $cableOnly = $place('物置', '2026-05-01 00:00:00', '2026-05-02 00:00:00');
        $tv = $item($wired, $device, 120, -40);
        $box = $item($wired, $device, -300, 7);
        $hdmi = $item($wired, $cable, 0, 0);
        $item($single, $device, 55, 66);
        $item($cableOnly, $cable, -8, 9);
        foreach ([[$tv, $cPorts[0]], [$box, $cPorts[1]]] as [$end, $port]) {
            $this->insert('connections', [
                'place_id' => $wired, 'a_item_id' => $end, 'a_port_id' => $dPort, 'b_item_id' => $hdmi, 'b_port_id' => $port, 'created_at' => $t,
            ]);
        }
        return compact('empty', 'wired', 'single', 'cableOnly');
    }

    /** @return list<array<string,mixed>> */
    private function all(string $sql): array
    {
        return $this->pdo->query($sql)->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function testSeedsOneDiagramPerPlaceWithAllItems(): void
    {
        $this->assertSame(12, count($this->copy(1, 12)));
        $this->migrator()->run();
        $this->assertFalse(TestDb::tableExists($this->pdo, 'diagrams'));
        $f = $this->fixture();

        $this->assertSame(
            ['0013_create_diagrams.sql', '0014_create_diagram_items.sql', '0015_seed_diagrams.sql', '0016_seed_diagram_items.sql'],
            $this->copy(13, 16),
        );
        $this->assertSame(
            ['0013_create_diagrams.sql', '0014_create_diagram_items.sql', '0015_seed_diagrams.sql', '0016_seed_diagram_items.sql'],
            $this->migrator()->run(),
        );

        // 場所ごとに 1 枚。名前は「全体」、時刻は場所の時刻
        $this->assertSame([
            ['place_id' => $f['empty'], 'name' => '全体', 'created_at' => '2026-02-01 01:02:03', 'updated_at' => '2026-02-03 04:05:06'],
            ['place_id' => $f['wired'], 'name' => '全体', 'created_at' => '2026-03-01 00:00:00', 'updated_at' => '2026-03-09 12:00:00'],
            ['place_id' => $f['single'], 'name' => '全体', 'created_at' => '2026-04-01 00:00:00', 'updated_at' => '2026-04-01 00:00:00'],
            ['place_id' => $f['cableOnly'], 'name' => '全体', 'created_at' => '2026-05-01 00:00:00', 'updated_at' => '2026-05-02 00:00:00'],
        ], array_map(
            static fn (array $r): array => ['place_id' => (int) $r['place_id']] + array_slice($r, 1),
            $this->all('SELECT place_id, name, created_at, updated_at FROM diagrams ORDER BY place_id'),
        ));

        // すべての実物（ケーブルも）が、その場所の図に、いまの位置で 1 回ずつ載る
        $expected = $this->all(
            'SELECT d.id AS diagram_id, i.id AS item_id, i.diagram_x AS x, i.diagram_y AS y
             FROM items i JOIN diagrams d ON d.place_id = i.place_id ORDER BY i.id'
        );
        $this->assertCount(5, $expected);
        $this->assertSame($expected, $this->all('SELECT diagram_id, item_id, x, y FROM diagram_items ORDER BY item_id'));
        $this->assertSame(
            [[120, -40], [-300, 7], [0, 0], [55, 66], [-8, 9]],
            array_map(static fn (array $r): array => [(int) $r['x'], (int) $r['y']], $expected),
        );
        // 実物 0 個の場所の図には、何も載らない
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM diagram_items di JOIN diagrams d ON d.id = di.diagram_id WHERE d.place_id = ?');
        $st->execute([$f['empty']]);
        $this->assertSame(0, (int) $st->fetchColumn());
        // ケーブルだけの場所（結線なし）でも、そのケーブルが、その場所の「全体」に、同じ位置で載る
        $st = $this->pdo->prepare(
            'SELECT d.name, di.x, di.y FROM diagram_items di JOIN diagrams d ON d.id = di.diagram_id WHERE d.place_id = ?'
        );
        $st->execute([$f['cableOnly']]);
        $this->assertSame([['name' => '全体', 'x' => -8, 'y' => 9]], array_map(
            static fn (array $r): array => ['name' => (string) $r['name'], 'x' => (int) $r['x'], 'y' => (int) $r['y']],
            $st->fetchAll(\PDO::FETCH_ASSOC),
        ));

        // もう一度 migrate しても、何も増えない
        $diagrams = $this->all('SELECT * FROM diagrams ORDER BY id');
        $items = $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id');
        $this->assertSame([], $this->migrator()->run());
        $this->assertSame($diagrams, $this->all('SELECT * FROM diagrams ORDER BY id'));
        $this->assertSame($items, $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id'));
    }

    public function testDropsOldPositionColumnsAfterSeeding(): void
    {
        // 0016 までの DB に区切り 6 の行を入れ、0016 までで移した後、0017 で items の古い列を消す
        $this->copy(1, 12);
        $this->migrator()->run();
        $this->fixture();
        $this->copy(13, 16);
        $this->migrator()->run();
        $moved = $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id');
        $this->assertCount(5, $moved);
        $this->assertContains('diagram_x', $this->itemColumns());

        $this->assertSame(['0017_drop_diagram_position_from_items.sql'], $this->copy(17, 17));
        $this->assertSame(['0017_drop_diagram_position_from_items.sql'], $this->migrator()->run());
        $columns = $this->itemColumns();
        $this->assertNotContains('diagram_x', $columns);
        $this->assertNotContains('diagram_y', $columns);
        // 配置図の列と、ほかの列は残る
        $this->assertSame(
            ['id', 'place_id', 'definition_id', 'name', 'cable_length_cm', 'created_at', 'updated_at', 'room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'],
            $columns,
        );
        // 図の位置は、1 つもずれない。実物も消えない
        $this->assertSame($moved, $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id'));
        $this->assertSame(5, (int) $this->pdo->query('SELECT COUNT(*) FROM items')->fetchColumn());
        // もう一度 migrate しても、何も適用されない
        $this->assertSame([], $this->migrator()->run());
    }

    public function testSeedingAgainAfterUnrecordedApplyAddsNothing(): void
    {
        // 0015 を適用した後、記録だけが失敗した（APPLIED BUT NOT RECORDED）ときを、記録の行を消して作る
        $this->copy(1, 12);
        $this->migrator()->run();
        $this->fixture();
        $this->assertSame(['0013_create_diagrams.sql', '0014_create_diagram_items.sql', '0015_seed_diagrams.sql'], $this->copy(13, 15));
        $this->migrator()->run();
        $diagrams = $this->all('SELECT * FROM diagrams ORDER BY id');
        $this->assertCount(4, $diagrams);
        $this->pdo->exec('DELETE FROM migrations WHERE version = 15');

        // 次の回に 0015 がもう一度流れても、場所ごとの図は 1 枚のまま。0016 は、その 1 枚にだけ載せる
        $this->copy(16, 16);
        $this->assertSame(['0015_seed_diagrams.sql', '0016_seed_diagram_items.sql'], $this->migrator()->run());
        $this->assertSame($diagrams, $this->all('SELECT * FROM diagrams ORDER BY id'));
        $items = $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id');
        $this->assertCount(5, $items);
        $this->assertSame(5, (int) $this->pdo->query('SELECT COUNT(DISTINCT item_id) FROM diagram_items')->fetchColumn());

        // 0015 と 0016 の両方が、もう一度流れても、図も diagram_items も増えない（0017 の前）
        $this->pdo->exec('DELETE FROM migrations WHERE version IN (15, 16)');
        $this->assertSame(['0015_seed_diagrams.sql', '0016_seed_diagram_items.sql'], $this->migrator()->run());
        $this->assertSame($diagrams, $this->all('SELECT * FROM diagrams ORDER BY id'));
        $this->assertSame($items, $this->all('SELECT * FROM diagram_items ORDER BY diagram_id, item_id'));
    }

    public function testSeedingLeavesPlacesAndDiagramsMadeByNewCode(): void
    {
        // 新しいコードを送った後、0015 の前に（0014 まで適用済み）、新しいコードで場所や図が作られたとき
        $this->copy(1, 14);
        $this->migrator()->run();
        $f = $this->fixture();
        $t = '2026-06-01 00:00:00';
        $owner = (int) $this->pdo->query('SELECT id FROM users')->fetchColumn();
        // 新しいコードで作った場所。「全体」が 1 枚ある
        $fresh = $this->insert('places', ['owner_id' => $owner, 'name' => '新', 'created_at' => $t, 'updated_at' => $t]);
        $freshDiagram = $this->insert('diagrams', ['place_id' => $fresh, 'name' => '全体', 'created_at' => $t, 'updated_at' => $t]);
        // 区切り 6 の場所に、新しいコードで図を 2 枚作り、2 枚目に実物を 1 個載せた
        $desk = $this->insert('diagrams', ['place_id' => $f['wired'], 'name' => '机', 'created_at' => $t, 'updated_at' => $t]);
        $shelf = $this->insert('diagrams', ['place_id' => $f['wired'], 'name' => '棚', 'created_at' => $t, 'updated_at' => $t]);
        [$tv, $box, $hdmi] = array_map('intval', $this->pdo->query(
            'SELECT id FROM items WHERE place_id = ' . $f['wired'] . ' ORDER BY id'
        )->fetchAll(\PDO::FETCH_COLUMN));
        $this->insert('diagram_items', ['diagram_id' => $shelf, 'item_id' => $tv, 'x' => 1, 'y' => 2]);

        $this->copy(15, 16);
        $this->assertSame(['0015_seed_diagrams.sql', '0016_seed_diagram_items.sql'], $this->migrator()->run());

        // 図がすでにある場所には、2 枚目の「全体」ができない
        $count = $this->pdo->prepare('SELECT COUNT(*) FROM diagrams WHERE place_id = ?');
        $count->execute([$fresh]);
        $this->assertSame(1, (int) $count->fetchColumn());
        $count->execute([$f['wired']]);
        $this->assertSame(2, (int) $count->fetchColumn());
        // 図の無かった場所には、「全体」が 1 枚ずつできる
        foreach (['empty', 'single', 'cableOnly'] as $k) {
            $count->execute([$f[$k]]);
            $this->assertSame(1, (int) $count->fetchColumn(), $k);
        }
        // 実物は、場所の最初の図（いちばん古い 1 枚）にだけ載る。すでにどこかの図に載っている実物は、載せ直さない
        $wired = $this->pdo->prepare('SELECT diagram_id, item_id, x, y FROM diagram_items WHERE diagram_id IN (?, ?) ORDER BY item_id');
        $wired->execute([$desk, $shelf]);
        $this->assertSame([
            [$shelf, $tv, 1, 2],
            [$desk, $box, -300, 7],
            [$desk, $hdmi, 0, 0],
        ], array_map(
            static fn (array $r): array => array_map('intval', array_values($r)),
            $wired->fetchAll(\PDO::FETCH_ASSOC),
        ));
        $empty = $this->pdo->prepare('SELECT COUNT(*) FROM diagram_items WHERE diagram_id = ?');
        $empty->execute([$freshDiagram]);
        $this->assertSame(0, (int) $empty->fetchColumn());
        $this->assertSame(5, (int) $this->pdo->query('SELECT COUNT(*) FROM diagram_items')->fetchColumn());
    }

    /** items の列の名前（並びの順） @return list<string> */
    private function itemColumns(): array
    {
        return array_map('strval', $this->pdo->query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'items' ORDER BY ordinal_position"
        )->fetchAll(\PDO::FETCH_COLUMN));
    }

    public function testTablesAndKeys(): void
    {
        $this->copy(1, 16);
        $this->migrator()->run();
        $cols = [];
        foreach ($this->all(
            "SELECT table_name AS t, column_name AS c, column_type AS type, is_nullable AS n
             FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name IN ('diagrams', 'diagram_items')"
        ) as $r) {
            $cols["{$r['t']}.{$r['c']}"] = strtolower((string) $r['type']) . ($r['n'] === 'YES' ? ' null' : '');
        }
        ksort($cols);
        $this->assertSame([
            'diagram_items.diagram_id' => 'bigint unsigned',
            'diagram_items.item_id' => 'bigint unsigned',
            'diagram_items.x' => 'int',
            'diagram_items.y' => 'int',
            'diagrams.created_at' => 'datetime',
            'diagrams.id' => 'bigint unsigned',
            'diagrams.name' => 'varchar(60)',
            'diagrams.place_id' => 'bigint unsigned',
            'diagrams.updated_at' => 'datetime',
        ], $cols);

        $keys = [];
        foreach ($this->all(
            "SELECT table_name AS t, index_name AS i, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols
             FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name IN ('diagrams', 'diagram_items')
             GROUP BY table_name, index_name"
        ) as $r) {
            $keys[] = "{$r['t']}: {$r['cols']}";
        }
        sort($keys);
        $this->assertSame(['diagram_items: diagram_id,item_id', 'diagram_items: item_id', 'diagrams: id', 'diagrams: place_id'], $keys);

        $fks = [];
        foreach ($this->all(
            "SELECT k.table_name AS t, k.column_name AS c, k.referenced_table_name AS rt, r.delete_rule AS rule
             FROM information_schema.key_column_usage k
             JOIN information_schema.referential_constraints r ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name
             WHERE k.table_schema = DATABASE() AND k.table_name IN ('diagrams', 'diagram_items') AND k.referenced_table_name IS NOT NULL"
        ) as $r) {
            $fks[] = "{$r['t']}.{$r['c']} > {$r['rt']} {$r['rule']}";
        }
        sort($fks);
        $this->assertSame([
            'diagram_items.diagram_id > diagrams CASCADE',
            'diagram_items.item_id > items CASCADE',
            'diagrams.place_id > places CASCADE',
        ], $fks);
    }
}
