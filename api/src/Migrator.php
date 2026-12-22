<?php
declare(strict_types=1);

namespace App;

class MigrationError extends \RuntimeException
{
    /** @param string $migrationFile 失敗したファイル名。ロックを取れなかったときなど、ファイルに関係ないときは空 */
    public function __construct(public readonly string $migrationFile, string $message, ?\Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }
}

/** SQL は成功したが、migrations への記録に失敗した。手で行を足すまで、次の実行は同じファイルをもう一度流してしまう */
final class MigrationRecordError extends MigrationError
{
}

final class Migrator
{
    private const LOCK = 'connections_migrate';
    private const NAME_PATTERN = '/^(\d{4})_[a-z0-9_]+\.sql$/';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $dir,
        private readonly int $lockWaitSeconds = 10,
    ) {
    }

    public function currentVersion(): int
    {
        $this->ensureTable();
        return (int) $this->pdo->query('SELECT COALESCE(MAX(version), 0) FROM migrations')->fetchColumn();
    }

    /** @return list<string> 未適用のファイル名。番号の順 */
    public function pending(): array
    {
        $this->ensureTable();
        $applied = array_map('intval', $this->pdo->query('SELECT version FROM migrations')->fetchAll(\PDO::FETCH_COLUMN));
        return array_keys(array_filter(
            $this->files(),
            static fn (int $version): bool => !in_array($version, $applied, true),
        ));
    }

    /** @return list<string> 今回適用したファイル名 */
    public function run(): array
    {
        $st = $this->pdo->prepare('SELECT GET_LOCK(?, ?)');
        $st->execute([self::LOCK, $this->lockWaitSeconds]);
        if ((int) $st->fetchColumn() !== 1) {
            throw new MigrationError('', 'lock');
        }
        try {
            $applied = [];
            foreach ($this->pending() as $name) {
                $this->apply($name);
                $applied[] = $name;
            }
            return $applied;
        } finally {
            $this->pdo->prepare('SELECT RELEASE_LOCK(?)')->execute([self::LOCK]);
        }
    }

    private function apply(string $name): void
    {
        $sql = file_get_contents($this->dir . '/' . $name);
        if ($sql === false) {
            throw new MigrationError($name, "読めません: $name");
        }
        try {
            $this->pdo->exec($sql);
        } catch (\PDOException $e) {
            error_log("migration failed: $name: " . $e->getMessage());
            throw new MigrationError($name, "適用に失敗しました: $name", $e);
        }
        // DDL は暗黙にコミットされるので、1 ファイルごとに記録する
        try {
            $this->pdo->prepare('INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, NOW())')
                ->execute([(int) substr($name, 0, 4), $name]);
        } catch (\PDOException $e) {
            error_log("APPLIED BUT NOT RECORDED: $name — migrations に手で行を足す必要があります: " . $e->getMessage());
            throw new MigrationRecordError($name, "記録に失敗しました: $name", $e);
        }
    }

    /** @return array<string,int> ファイル名 => 番号。番号の順 */
    private function files(): array
    {
        $files = [];
        $byVersion = [];
        $names = is_dir($this->dir) ? scandir($this->dir) : false;
        if ($names === false) {
            error_log('migrations directory not found: ' . $this->dir);
            throw new MigrationError('', 'directory');
        }
        foreach ($names as $name) {
            if (preg_match(self::NAME_PATTERN, $name, $m) !== 1) {
                continue;
            }
            $version = (int) $m[1];
            if (isset($byVersion[$version])) {
                throw new MigrationError($name, "番号が重複しています: {$byVersion[$version]}, $name");
            }
            $byVersion[$version] = $name;
        }
        ksort($byVersion);
        foreach ($byVersion as $version => $name) {
            $files[$name] = $version;
        }
        return $files;
    }

    private function ensureTable(): void
    {
        $this->pdo->exec(
            'CREATE TABLE IF NOT EXISTS migrations ('
            . 'version INT PRIMARY KEY, name VARCHAR(255) NOT NULL, applied_at DATETIME NOT NULL'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
        );
    }
}
