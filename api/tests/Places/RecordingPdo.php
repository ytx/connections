<?php
declare(strict_types=1);

namespace Tests\Places;

use Tests\TestDb;

/**
 * 送った文を覚える PDO（どの文でロックを待ったかを見るため）。トランザクションの始まりは 'BEGIN' として覚える。
 * beforeBegin を置くと、トランザクションを始める直前に呼ぶ（トランザクションの前に読んだ後の、ほかの書き込みをまねるため）。
 * 1 回だけではなく、トランザクションを始めるたびに呼ばれる（1 回だけにしたいときは、呼ばれた中で null に戻す）
 */
final class RecordingPdo extends \PDO
{
    /** @var list<string> */
    public array $sqls = [];

    /** @var (\Closure(): void)|null */
    public ?\Closure $beforeBegin = null;

    public static function open(): self
    {
        $db = TestDb::values()['db'];
        return new self(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], $db['port'], $db['name']),
            $db['user'],
            $db['password'],
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_EMULATE_PREPARES => false],
        );
    }

    public function prepare(string $query, array $options = []): \PDOStatement|false
    {
        $this->sqls[] = $query;
        return parent::prepare($query, $options);
    }

    public function beginTransaction(): bool
    {
        if ($this->beforeBegin !== null) {
            ($this->beforeBegin)();
        }
        $this->sqls[] = 'BEGIN';
        return parent::beginTransaction();
    }
}
