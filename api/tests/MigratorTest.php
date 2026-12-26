<?php
declare(strict_types=1);

namespace Tests;

use App\MigrationError;
use App\MigrationRecordError;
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
                $this->migrator(0)->run(function (): void {
                    $this->fail('ロックを取れないときは、続きの処理（汎用の定義を合わせる）も行わない');
                });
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

    public function testThenRunsInsideTheLock(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        $other = TestDb::connect();
        $seen = null;
        $this->assertSame(['0001_a.sql'], $this->migrator()->run(function () use ($other, &$seen): void {
            $seen = [
                TestDb::tableExists($this->pdo, 't_a'),
                (int) $other->query("SELECT IS_FREE_LOCK('connections_migrate')")->fetchColumn(),
            ];
        }));
        // SQL の適用の後で、ロックを持ったまま呼ばれる
        $this->assertSame([true, 0], $seen);
        $this->assertSame(1, (int) $other->query("SELECT IS_FREE_LOCK('connections_migrate')")->fetchColumn());
    }

    public function testLockIsReleasedWhenThenThrows(): void
    {
        $this->put('0001_a.sql', 'CREATE TABLE t_a (id INT PRIMARY KEY)');
        try {
            $this->migrator()->run(fn () => throw new \DomainException('合わせられない'));
            $this->fail('例外がそのまま出るはず');
        } catch (\DomainException $e) {
            $this->assertSame('合わせられない', $e->getMessage());
        }
        $other = TestDb::connect();
        $this->assertSame(1, (int) $other->query("SELECT IS_FREE_LOCK('connections_migrate')")->fetchColumn());
        $this->assertTrue(TestDb::tableExists($this->pdo, 't_a'));
    }

    public function testMissingDirectoryThrows(): void
    {
        $m = new Migrator($this->pdo, $this->dir . '/nope', 0);
        $prev = ini_set('error_log', '/dev/null');
        try {
            foreach ([fn () => $m->pending(), fn () => $m->run()] as $call) {
                try {
                    $call();
                    $this->fail('MigrationError が出るはず');
                } catch (MigrationError $e) {
                    $this->assertSame('', $e->migrationFile);
                    $this->assertStringNotContainsString('nope', $e->getMessage());
                }
            }
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
    }

    public function testRecordFailureIsDistinguished(): void
    {
        // SQL は成功するが、migrations の名前を変えてしまうので記録（INSERT）が失敗する
        $this->put('0001_rename.sql', 'RENAME TABLE migrations TO t_renamed');
        $prev = ini_set('error_log', '/dev/null');
        try {
            $this->migrator()->run();
            $this->fail('MigrationRecordError が出るはず');
        } catch (MigrationRecordError $e) {
            $this->assertSame('0001_rename.sql', $e->migrationFile);
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertTrue(TestDb::tableExists($this->pdo, 't_renamed'));
    }
}
