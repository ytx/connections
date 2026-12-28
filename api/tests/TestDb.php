<?php
declare(strict_types=1);

namespace Tests;

use App\Config;
use App\Db;

/** テスト用の DB の接続先を決める、唯一の場所。connections_test だけを使う */
final class TestDb
{
    /** @return array<string,mixed> */
    public static function values(): array
    {
        // deploy_token は、IP アドレスのハッシュの鍵にも使う（空だと「はじめる」が 503 になる）
        return ['env' => 'test', 'app_url' => TestHost::APP_URL, 'deploy_token' => 'test-deploy-token', 'db' => [
            // 既定は compose の db サービス。CI では TEST_DB_HOST / TEST_DB_PORT で上書きする
            'host' => getenv('TEST_DB_HOST') ?: 'db',
            'port' => (int) (getenv('TEST_DB_PORT') ?: 3306),
            'name' => 'connections_test',
            'user' => 'connections',
            'password' => 'connections',
        ]];
    }

    public static function config(): Config
    {
        return new Config(self::values());
    }

    public static function connect(): \PDO
    {
        return Db::connect(self::config());
    }

    /** connections_test の全テーブルを消す */
    public static function dropAll(\PDO $pdo): void
    {
        $tables = $pdo->query('SHOW TABLES')->fetchAll(\PDO::FETCH_COLUMN);
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach ($tables as $t) {
            $pdo->exec('DROP TABLE `' . str_replace('`', '``', (string) $t) . '`');
        }
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    public static function tableExists(\PDO $pdo, string $name): bool
    {
        $st = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?');
        $st->execute([$name]);
        return (int) $st->fetchColumn() > 0;
    }
}
