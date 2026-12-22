<?php
declare(strict_types=1);

namespace Tests;

/** テスト用の _private の代わりになる一時フォルダ。migrations/ と var/ を持つ */
final class PrivateDir
{
    /** @param bool $withRealMigrations true なら api/migrations の SQL を写す */
    public static function create(bool $withRealMigrations = false): string
    {
        $dir = sys_get_temp_dir() . '/private-test-' . bin2hex(random_bytes(6));
        mkdir($dir . '/migrations', 0777, true);
        mkdir($dir . '/var');
        if ($withRealMigrations) {
            foreach (glob(__DIR__ . '/../migrations/*.sql') ?: [] as $file) {
                copy($file, $dir . '/migrations/' . basename($file));
            }
        }
        return $dir;
    }

    public static function remove(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        foreach (new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST,
        ) as $item) {
            $item->isDir() && !$item->isLink() ? rmdir($item->getPathname()) : unlink($item->getPathname());
        }
        rmdir($dir);
    }
}
