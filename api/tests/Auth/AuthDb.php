<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Migrator;
use Tests\TestDb;

/**
 * 本物の migrations を全部適用した、まっさらな DB を返す。
 *
 * テーブルを作り直すのは遅い（30 個の変更で、約 0.5 秒）。最初の 1 回だけ作り直して、その時点の中身を覚え、
 * 2 回目からは、変わったテーブルだけを、覚えた中身に戻す。テーブルの形が変わっていたら（変更そのものを
 * 試すテストの後など）、作り直す。
 */
final class AuthDb
{
    /** @var ?array{shape: string, tables: array<string, array{rows: list<array<string, mixed>>, next: ?int}>} */
    private static ?array $clean = null;

    public static function fresh(): \PDO
    {
        $pdo = TestDb::connect();
        // 次の番号（AUTO_INCREMENT）を、古い統計ではなく、いまの値で読む
        $pdo->exec('SET SESSION information_schema_stats_expiry = 0');
        if (self::$clean !== null && self::shape($pdo) === self::$clean['shape']) {
            self::restore($pdo, self::$clean['tables']);
            return $pdo;
        }
        TestDb::dropAll($pdo);
        (new Migrator($pdo, __DIR__ . '/../../migrations', 0))->run();
        self::$clean = ['shape' => self::shape($pdo), 'tables' => self::capture($pdo)];
        return $pdo;
    }

    /** テーブル、列、索引、外部キーの形を、1 つの文字にまとめる */
    private static function shape(\PDO $pdo): string
    {
        $parts = [];
        foreach ([
            'SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA,
                    CHARACTER_SET_NAME, COLLATION_NAME, GENERATION_EXPRESSION
               FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION',
            'SELECT TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX, COLUMN_NAME, NON_UNIQUE, SUB_PART
               FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX',
            'SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME, UPDATE_RULE, DELETE_RULE
               FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() ORDER BY TABLE_NAME, CONSTRAINT_NAME',
            'SELECT TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION, COLUMN_NAME, REFERENCED_COLUMN_NAME
               FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION',
            'SELECT TABLE_NAME, CONSTRAINT_NAME, CONSTRAINT_TYPE, ENFORCED
               FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, CONSTRAINT_NAME',
        ] as $sql) {
            $parts[] = $pdo->query($sql)->fetchAll(\PDO::FETCH_NUM);
        }
        return md5(serialize($parts));
    }

    /** @return array<string, array{rows: list<array<string, mixed>>, next: ?int}> */
    private static function capture(\PDO $pdo): array
    {
        $tables = [];
        foreach (self::nextIds($pdo) as $table => $next) {
            $tables[$table] = ['rows' => self::rows($pdo, $table), 'next' => $next];
        }
        return $tables;
    }

    /** @param array<string, array{rows: list<array<string, mixed>>, next: ?int}> $clean */
    private static function restore(\PDO $pdo, array $clean): void
    {
        $nextIds = self::nextIds($pdo);
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            foreach ($clean as $table => $was) {
                $name = self::quote($table);
                $rows = self::rows($pdo, $table, $was['rows'] === [] ? 1 : null);
                if ($rows === $was['rows'] && $nextIds[$table] === $was['next']) {
                    continue;
                }
                $pdo->exec("TRUNCATE TABLE $name");
                foreach ($was['rows'] as $row) {
                    $columns = implode(', ', array_map(self::quote(...), array_keys($row)));
                    $marks = implode(', ', array_fill(0, count($row), '?'));
                    $pdo->prepare("INSERT INTO $name ($columns) VALUES ($marks)")->execute(array_values($row));
                }
                if ($was['next'] !== null && $was['next'] > 1) {
                    $pdo->exec("ALTER TABLE $name AUTO_INCREMENT = " . $was['next']);
                }
            }
        } finally {
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
    }

    /** @return array<string, ?int> テーブルの名前 => 次の番号（番号を振らないテーブルは null） */
    private static function nextIds(\PDO $pdo): array
    {
        $rows = $pdo->query(
            'SELECT TABLE_NAME, AUTO_INCREMENT FROM information_schema.TABLES
              WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME'
        )->fetchAll(\PDO::FETCH_NUM);
        $next = [];
        foreach ($rows as [$table, $value]) {
            $next[(string) $table] = $value === null ? null : (int) $value;
        }
        return $next;
    }

    /** @return list<array<string, mixed>> */
    private static function rows(\PDO $pdo, string $table, ?int $limit = null): array
    {
        $sql = 'SELECT * FROM ' . self::quote($table) . ($limit === null ? '' : " LIMIT $limit");
        return $pdo->query($sql)->fetchAll(\PDO::FETCH_ASSOC);
    }

    private static function quote(string $name): string
    {
        return '`' . str_replace('`', '``', $name) . '`';
    }
}
