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
