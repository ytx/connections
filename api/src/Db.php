<?php
declare(strict_types=1);

namespace App;

final class Db
{
    public static function connect(Config $config): \PDO
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $config->get('db.host'),
            $config->get('db.port'),
            $config->get('db.name'),
        );
        return new \PDO($dsn, (string) $config->get('db.user'), (string) $config->get('db.password'), [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_EMULATE_PREPARES => false,
            self::multiStatementsAttr() => false,
        ]);
    }

    /** PHP 8.5 では PDO::MYSQL_ATTR_* が非推奨なので、あれば Pdo\Mysql の定数を使う */
    private static function multiStatementsAttr(): int
    {
        return defined('Pdo\Mysql::ATTR_MULTI_STATEMENTS')
            ? constant('Pdo\Mysql::ATTR_MULTI_STATEMENTS')
            : constant('PDO::MYSQL_ATTR_MULTI_STATEMENTS');
    }
}
