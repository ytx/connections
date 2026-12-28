<?php
declare(strict_types=1);

namespace Tests\Auth;

use Tests\TestDb;

/** 決めた文の prepare だけを失敗させる、テストの DB への接続（起きないはずの失敗をまねる） */
final class FailingPdo extends \PDO
{
    /** @var \Closure(string, \PDO): bool */
    private \Closure $fails;

    /** @param \Closure(string, \PDO): bool $fails 文と接続を受けて、失敗させるなら true */
    public static function open(\Closure $fails): self
    {
        $db = TestDb::values()['db'];
        $pdo = new self(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], $db['port'], $db['name']),
            $db['user'],
            $db['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_EMULATE_PREPARES => false],
        );
        $pdo->fails = $fails;
        return $pdo;
    }

    public function prepare(string $query, array $options = []): \PDOStatement|false
    {
        if (($this->fails)($query, $this)) {
            throw new \RuntimeException('blocked by test');
        }
        return parent::prepare($query, $options);
    }

    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): \PDOStatement|false
    {
        if (($this->fails)($query, $this)) {
            throw new \RuntimeException('blocked by test');
        }
        return parent::query($query, $fetchMode, ...$fetchModeArgs);
    }
}
