<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Migrator;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

/**
 * 定義の公開の状態の列（0025〜0027）。0024 までを適用した DB に、汎用の定義と、ふつうの定義を入れてから、残りを適用する。
 * 汎用の定義は公開中、ふつうの定義は公開していない、になる
 */
final class PublishMigrationTest extends TestCase
{
    private const SOURCE = __DIR__ . '/../../migrations';
    private const T = '2026-01-01 00:00:00';

    private \PDO $pdo;
    private string $dir;

    protected function setUp(): void
    {
        $this->pdo = TestDb::connect();
        TestDb::dropAll($this->pdo);
        $this->dir = sys_get_temp_dir() . '/publish-migration-' . bin2hex(random_bytes(6));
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

    public function testGenericDefinitionsBecomePublishedAndOthersPrivate(): void
    {
        $this->copy(1, 24);
        (new Migrator($this->pdo, $this->dir, 0))->run();
        $owner = (int) $this->pdo->query("SELECT id FROM users WHERE system_key = 'generic'")->fetchColumn();
        $this->assertGreaterThan(0, $owner);
        $user = $this->insert('users', ['public_id' => 'useraaaaaaaa', 'created_at' => self::T, 'last_seen_at' => self::T]);
        $generic = $this->insert('definitions', [
            'owner_id' => $owner, 'kind' => 'cable', 'maker' => '', 'model' => '', 'name' => 'HDMI', 'memo' => '',
            'generic_key' => 'cable-hdmi', 'created_at' => self::T, 'updated_at' => self::T,
        ]);
        $hiddenGeneric = $this->insert('definitions', [
            'owner_id' => $owner, 'kind' => 'cable', 'maker' => '', 'model' => '', 'name' => 'VGA', 'memo' => '',
            'generic_key' => 'cable-vga', 'hidden_at' => self::T, 'created_at' => self::T, 'updated_at' => self::T,
        ]);
        $own = $this->insert('definitions', [
            'owner_id' => $user, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'TV', 'memo' => '',
            'created_at' => self::T, 'updated_at' => self::T,
        ]);

        $names = $this->copy(25, 27);
        $this->assertSame([
            '0025_add_publish_to_definitions.sql', '0026_publish_generic_definitions.sql', '0027_add_publish_index_to_definitions.sql',
        ], $names);
        $this->assertSame($names, (new Migrator($this->pdo, $this->dir, 0))->run());

        $states = $this->pdo->query('SELECT id, publish_state, publish_reason, publish_decided_at, publish_decided_by, publish_requested_at FROM definitions ORDER BY id')
            ->fetchAll(\PDO::FETCH_ASSOC);
        $none = ['publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null];
        $this->assertSame([
            ['id' => $generic, 'publish_state' => 'published'] + $none,
            ['id' => $hiddenGeneric, 'publish_state' => 'published'] + $none,
            ['id' => $own, 'publish_state' => 'private'] + $none,
        ], array_map(static fn (array $r): array => ['id' => (int) $r['id']] + $r, $states));

        // 列の形
        $cols = [];
        foreach ($this->pdo->query(
            "SELECT column_name AS c, column_type AS t, is_nullable AS n, column_default AS d FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'definitions' AND column_name LIKE 'publish\\_%'"
        ) as $r) {
            $cols[(string) $r['c']] = [strtolower((string) $r['t']), (string) $r['n'], $r['d'] === null ? null : trim((string) $r['d'], "'")];
        }
        ksort($cols);
        $this->assertSame([
            'publish_decided_at' => ['datetime', 'YES', null],
            'publish_decided_by' => ["enum('claude','admin')", 'YES', null],
            'publish_reason' => ['varchar(200)', 'YES', null],
            'publish_requested_at' => ['datetime', 'YES', null],
            'publish_state' => ["enum('private','pending','published','rejected','held')", 'NO', 'private'],
        ], $cols);

        // 索引（確認の列を、申し込みの順に読む）
        $index = $this->pdo->query(
            "SELECT column_name FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'definitions' AND index_name = 'ix_definitions_publish' ORDER BY seq_in_index"
        )->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertSame(['publish_state', 'publish_requested_at'], array_map('strval', $index));

        // もう一度流しても、何もしない
        $this->assertSame([], (new Migrator($this->pdo, $this->dir, 0))->run());
    }
}
