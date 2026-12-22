<?php
declare(strict_types=1);

namespace Tests;

use App\MigrationError;
use App\Migrator;
use PHPUnit\Framework\TestCase;

final class MigratorTest extends TestCase
{
    private \PDO $pdo;
    private string $dir;

    protected function setUp(): void
    {
        $this->pdo = TestDb::connect();
        TestDb::dropAll($this->pdo);
        $this->dir = sys_get_temp_dir() . '/migrator-test-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->dir . '/*') ?: [] as $f) {
            unlink($f);
        }
        rmdir($this->dir);
        TestDb::dropAll($this->pdo);
    }

    private function put(string $name, string $sql): void
    {
        file_put_contents($this->dir . '/' . $name, $sql);
    }

    private function migrator(int $lockWait = 0): Migrator
    {
        return new Migrator($this->pdo, $this->dir, $lockWait);
    }

    public function testRunAppliesInOrderAndRecords(): void
    {
        $this->put('0002_b.sql', 'CREATE TABLE t_b (id INT PRIMARY KEY)');
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $m = $this->migrator();
        $this->assertSame(['0001_a.sql', '0002_b.sql'], $m->run());
        $this->assertSame(2, $m->currentVersion());
    }

    public function testSecondRunAppliesNothing(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $m = $this->migrator();
        $m->run();
        $this->assertSame([], $m->run());
    }

    public function testFailureStopsAndKeepsEarlier(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $this->put('0002_bad.sql', 'CREATE TABEL oops');
        $this->put('0003_c.sql', 'CREATE TABLE t_c (id INT PRIMARY KEY)');
        $m = $this->migrator();
        $prev = ini_set('error_log', '/dev/null');
        try {
            $m->run();
            $this->fail('MigrationError が出るはず');
        } catch (MigrationError $e) {
            $this->assertSame('0002_bad.sql', $e->migrationFile);
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(1, $m->currentVersion());
        $this->assertFalse(TestDb::tableExists($this->pdo, 't_c'));
    }

    public function testRerunAfterFixContinues(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $this->put('0002_bad.sql', 'CREATE TABEL oops');
        $this->put('0003_c.sql', 'CREATE TABLE t_c (id INT PRIMARY KEY)');
        $m = $this->migrator();
        $prev = ini_set('error_log', '/dev/null');
        try {
            $m->run();
        } catch (MigrationError) {
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->put('0002_bad.sql', 'CREATE TABLE t_b (id INT PRIMARY KEY)');
        $this->assertSame(['0002_bad.sql', '0003_c.sql'], $m->run());
    }

    public function testIgnoresFilesWithBadNames(): void
    {
        $this->put('readme.md', 'x');
        $this->put('1_a.sql', 'CREATE TABLE t_x (id INT)');
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $this->assertSame(['0001_a.sql'], $this->migrator()->pending());
    }

    public function testDuplicateVersionThrows(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $this->put('0001_b.sql', 'CREATE TABLE t_b (id INT PRIMARY KEY)');
        $this->expectException(MigrationError::class);
        $this->migrator()->run();
    }

    public function testConcurrentRunDoesNotApplyTwice(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $other = TestDb::connect();
        $this->assertSame(1, (int) $other->query("SELECT GET_LOCK('connections_migrate', 0)")->fetchColumn());
        try {
            $prev = ini_set('error_log', '/dev/null');
            try {
                $this->migrator(0)->run();
                $this->fail('ロックを取れないので MigrationError が出るはず');
            } catch (MigrationError) {
            } finally {
                ini_set('error_log', $prev === false ? '' : $prev);
            }
        } finally {
            $other->query("SELECT RELEASE_LOCK('connections_migrate')")->fetchColumn();
        }
        $this->assertFalse(TestDb::tableExists($this->pdo, 't_a'));
        $this->assertSame(['0001_a.sql'], $this->migrator()->run());
    }
}
