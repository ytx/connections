<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Migrator;
use Tests\TestDb;

/** テーブルを作り直して、本物の migrations を全部適用する */
final class AuthDb
{
    public static function fresh(): \PDO
    {
        $pdo = TestDb::connect();
        TestDb::dropAll($pdo);
        (new Migrator($pdo, __DIR__ . '/../../migrations', 0))->run();
        return $pdo;
    }
}
