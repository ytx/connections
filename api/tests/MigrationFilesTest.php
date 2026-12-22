<?php
declare(strict_types=1);

namespace Tests;

use PHPUnit\Framework\TestCase;

final class MigrationFilesTest extends TestCase
{
    public function testEveryFileHasValidNameAndSingleStatement(): void
    {
        $files = glob(__DIR__ . '/../migrations/*.sql') ?: [];
        $this->assertNotEmpty($files);
        foreach ($files as $path) {
            $name = basename($path);
            $this->assertMatchesRegularExpression('/^\d{4}_[a-z0-9_]+\.sql$/', $name);
            $sql = (string) file_get_contents($path);
            $sql = preg_replace('#/\*.*?\*/#s', '', $sql);
            $sql = preg_replace('/^\s*--.*$/m', '', $sql);
            $sql = rtrim(trim($sql), ';');
            $this->assertStringNotContainsString(';', $sql, "$name に複数の文があります");
        }
    }
}
