<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Migrator;
use PHPUnit\Framework\TestCase;
use Tests\TestDb;

/**
 * 区切り 11 の users の作り直し（0020〜0023）。0019 までを適用した DB（区切り 10 までの形）に、
 * 利用者、場所、定義、鍵を直接入れてから、残りの SQL を適用する。
 * 汎用の定義の持ち主を除く利用者が消え（場所、定義、鍵は外部キーで一緒に消える）、汎用の定義は残ることを確かめる
 */
final class ResetUsersMigrationTest extends TestCase
{
    private const SOURCE = __DIR__ . '/../../migrations';
    private const T = '2026-01-01 00:00:00';

    private \PDO $pdo;
    private string $dir;

    protected function setUp(): void
    {
        $this->pdo = TestDb::connect();
        TestDb::dropAll($this->pdo);
        $this->dir = sys_get_temp_dir() . '/reset-users-migration-' . bin2hex(random_bytes(6));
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

    private function scalar(string $sql): int
    {
        return (int) $this->pdo->query($sql)->fetchColumn();
    }

    /** @return list<string> users の列の名前 */
    private function userColumns(): array
    {
        return array_map('strval', $this->pdo->query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' ORDER BY ordinal_position",
        )->fetchAll(\PDO::FETCH_COLUMN));
    }

    public function testRemovesAllUsersButTheGenericOwnerAndKeepsGenericDefinitions(): void
    {
        $this->copy(1, 19);
        (new Migrator($this->pdo, $this->dir, 0))->run();
        $genericOwner = $this->scalar("SELECT id FROM users WHERE google_sub = 'app:generic'");
        $this->assertGreaterThan(0, $genericOwner);

        // 汎用の定義（GenericCatalog が作る形をまねる）
        $generic = $this->insert('definitions', [
            'owner_id' => $genericOwner, 'kind' => 'cable', 'maker' => '', 'model' => '', 'name' => 'HDMI', 'memo' => '',
            'generic_key' => 'cable-hdmi', 'created_at' => self::T, 'updated_at' => self::T,
        ]);
        $genericPort = $this->insert('definition_ports', [
            'definition_id' => $generic, 'port_key' => 'aaaaaaaaaaaaaaa1', 'label' => 'A', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => '', 'position' => 0,
        ]);

        // 区切り 10 までの利用者 2 人：場所、結線図、定義（汎用の写しを含む）、実物、鍵
        foreach (['a', 'b'] as $sub) {
            $user = $this->insert('users', [
                'google_sub' => $sub, 'email' => "$sub@example.com", 'name' => $sub, 'created_at' => self::T, 'last_login_at' => self::T,
            ]);
            $place = $this->insert('places', ['owner_id' => $user, 'name' => '自宅', 'created_at' => self::T, 'updated_at' => self::T]);
            $this->insert('diagrams', ['place_id' => $place, 'name' => '全体', 'created_at' => self::T, 'updated_at' => self::T]);
            $own = $this->insert('definitions', [
                'owner_id' => $user, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'TV', 'memo' => '',
                'created_at' => self::T, 'updated_at' => self::T,
            ]);
            $copy = $this->insert('definitions', [
                'owner_id' => $user, 'kind' => 'cable', 'maker' => '', 'model' => '', 'name' => 'HDMI', 'memo' => '',
                'source_definition_id' => $generic, 'source_version' => 1, 'created_at' => self::T, 'updated_at' => self::T,
            ]);
            foreach ([$own, $copy, $generic] as $def) {
                $this->insert('items', [
                    'place_id' => $place, 'definition_id' => $def, 'name' => null, 'cable_length_cm' => null, 'created_at' => self::T, 'updated_at' => self::T,
                ]);
            }
            $st = $this->pdo->prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
            $st->bindValue(1, random_bytes(32), \PDO::PARAM_LOB);
            $st->bindValue(2, $user, \PDO::PARAM_INT);
            $st->bindValue(3, self::T);
            $st->bindValue(4, '2026-02-01 00:00:00');
            $st->execute();
        }
        $this->assertSame(3, $this->scalar('SELECT COUNT(*) FROM users'));
        $this->assertSame(6, $this->scalar('SELECT COUNT(*) FROM items'));

        $applied = (new Migrator($this->pdo, $this->dir, 0))->run();
        $this->assertSame([], $applied);   // まだ写していない
        $names = $this->copy(20, 23);
        $this->assertSame($names, (new Migrator($this->pdo, $this->dir, 0))->run());

        // 残るのは、汎用の定義の持ち主だけ
        $rows = $this->pdo->query('SELECT * FROM users')->fetchAll(\PDO::FETCH_ASSOC);
        $this->assertSame([[
            'id' => $genericOwner, 'suspended_at' => null, 'created_at' => '2026-12-26 00:00:00',
            'public_id' => 'genericowner', 'system_key' => 'generic', 'recovery_hash' => null, 'recovery_created_at' => null,
            'last_seen_at' => '2026-12-26 00:00:00',
        ]], array_map(static fn (array $r): array => ['id' => (int) $r['id']] + $r, $rows));
        // 場所、結線図、実物、鍵、利用者の定義は、一緒に消えた
        foreach (['places', 'diagrams', 'items', 'sessions'] as $table) {
            $this->assertSame(0, $this->scalar("SELECT COUNT(*) FROM `$table`"), $table);
        }
        // 汎用の定義と、そのポートは残る
        $this->assertSame([$generic], array_map('intval', $this->pdo->query('SELECT id FROM definitions')->fetchAll(\PDO::FETCH_COLUMN)));
        $this->assertSame([$genericPort], array_map('intval', $this->pdo->query('SELECT id FROM definition_ports')->fetchAll(\PDO::FETCH_COLUMN)));

        // 列：Google の列は無く、新しい列がある
        $this->assertSame(
            ['id', 'suspended_at', 'created_at', 'public_id', 'system_key', 'recovery_hash', 'recovery_created_at', 'last_seen_at'],
            $this->userColumns(),
        );
    }

    /**
     * 決まった誤り（MySQL の誤りの番号）で断られることを確かめる。ほかの誤りでは通らない
     * （1048: NULL は入れられない、1062: 重なった、1364: 既定の値の無い列を省いた）
     */
    private function assertRejected(int $mysqlError, \Closure $insert, string $what): void
    {
        $sqlState = $mysqlError === 1364 ? 'HY000' : '23000';
        try {
            $insert();
        } catch (\PDOException $e) {
            $this->assertSame($sqlState, $e->getCode(), $what . ': ' . $e->getMessage());
            $this->assertSame($mysqlError, (int) ($e->errorInfo[1] ?? 0), $what . ': ' . $e->getMessage());
            return;
        }
        $this->fail('入ってはいけない: ' . $what);
    }

    public function testNewColumnsAreConstrained(): void
    {
        $this->copy(1, 23);
        (new Migrator($this->pdo, $this->dir, 0))->run();
        $add = fn (array $cols): int => $this->insert('users', $cols + ['created_at' => self::T, 'last_seen_at' => self::T]);
        $add(['public_id' => 'aaaaaaaaaaa1']);
        // public_id は必須で、重ならない
        $this->assertRejected(1364, fn () => $add([]), 'public_id なし');
        $this->assertRejected(1062, fn () => $add(['public_id' => 'aaaaaaaaaaa1']), 'public_id の重なり');
        $this->assertRejected(1048, fn () => $add(['public_id' => null]), 'public_id が NULL');
        // system_key は、汎用の定義の持ち主の 1 行だけ
        $this->assertRejected(1062, fn () => $add(['public_id' => 'aaaaaaaaaaa2', 'system_key' => 'generic']), 'system_key の重なり');
        // recovery_hash は重ならない（NULL は、いくつでも）
        $hash = random_bytes(32);
        $st = $this->pdo->prepare('INSERT INTO users (public_id, recovery_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)');
        $st->bindValue(1, 'aaaaaaaaaaa3');
        $st->bindValue(2, $hash, \PDO::PARAM_LOB);
        $st->bindValue(3, self::T);
        $st->bindValue(4, self::T);
        $st->execute();
        $st->bindValue(1, 'aaaaaaaaaaa4');
        $this->assertRejected(1062, fn () => $st->execute(), 'recovery_hash の重なり');
        $add(['public_id' => 'aaaaaaaaaaa5']);
        $this->assertSame(3, $this->scalar('SELECT COUNT(*) FROM users WHERE recovery_hash IS NULL'));
        // last_seen_at は必須
        $this->assertRejected(1364, fn () => $this->insert('users', ['public_id' => 'aaaaaaaaaaa6', 'created_at' => self::T]), 'last_seen_at なし');
    }
}
