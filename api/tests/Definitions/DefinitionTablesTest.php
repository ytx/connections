<?php
declare(strict_types=1);

namespace Tests\Definitions;

use PHPUnit\Framework\TestCase;
use Tests\Auth\AuthDb;
use Tests\TestDb;

final class DefinitionTablesTest extends TestCase
{
    private \PDO $pdo;

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
    }

    protected function tearDown(): void
    {
        TestDb::dropAll($this->pdo);
    }

    private function addUser(string $sub): int
    {
        $st = $this->pdo->prepare('INSERT INTO users (google_sub, email, name, picture_url, created_at, last_login_at) VALUES (?, ?, ?, NULL, ?, ?)');
        $st->execute([$sub, $sub . '@example.com', $sub, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        return (int) $this->pdo->lastInsertId();
    }

    private function addDefinition(int $owner, ?int $source = null): int
    {
        $st = $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, source_definition_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $st->execute([$owner, 'device', '', '', 'Dock', '', $source, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        return (int) $this->pdo->lastInsertId();
    }

    private function addPort(int $definition, string $key): void
    {
        $st = $this->pdo->prepare('INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, position) VALUES (?, ?, ?, ?, ?, ?, ?)');
        $st->execute([$definition, $key, 'USB', 'usb-c', 'female', '', 0]);
    }

    private function rows(string $table): int
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
    }

    public function testTablesExist(): void
    {
        $this->assertTrue(TestDb::tableExists($this->pdo, 'definitions'));
        $this->assertTrue(TestDb::tableExists($this->pdo, 'definition_ports'));
    }

    public function testDeletingUserDeletesDefinitionsAndPorts(): void
    {
        $a = $this->addUser('a');
        $d = $this->addDefinition($a);
        $this->addPort($d, '0123456789abcdef');
        $this->pdo->exec('DELETE FROM users WHERE id = ' . $a);
        $this->assertSame(0, $this->rows('definitions'));
        $this->assertSame(0, $this->rows('definition_ports'));
    }

    public function testDeletingSourceKeepsCopyAndClearsSource(): void
    {
        $a = $this->addUser('a');
        $b = $this->addUser('b');
        $src = $this->addDefinition($a);
        $copy = $this->addDefinition($b, $src);
        $this->pdo->exec('DELETE FROM definitions WHERE id = ' . $src);
        $row = $this->pdo->query('SELECT id, source_definition_id FROM definitions')->fetchAll();
        $this->assertCount(1, $row);
        $this->assertSame($copy, (int) $row[0]['id']);
        $this->assertNull($row[0]['source_definition_id']);
    }

    public function testDeletingUserKeepsOthersCopies(): void
    {
        $a = $this->addUser('a');
        $b = $this->addUser('b');
        $src = $this->addDefinition($a);
        $copy = $this->addDefinition($b, $src);
        $this->pdo->exec('DELETE FROM users WHERE id = ' . $a);
        $row = $this->pdo->query('SELECT id, source_definition_id FROM definitions')->fetchAll();
        $this->assertCount(1, $row);
        $this->assertSame($copy, (int) $row[0]['id']);
        $this->assertNull($row[0]['source_definition_id']);
    }

    public function testPortKeyIsUniquePerDefinition(): void
    {
        $a = $this->addUser('a');
        $d1 = $this->addDefinition($a);
        $d2 = $this->addDefinition($a);
        $this->addPort($d1, '0123456789abcdef');
        $this->addPort($d2, '0123456789abcdef');
        $this->expectException(\PDOException::class);
        $this->addPort($d1, '0123456789abcdef');
    }

    public function testPortKeyIsCaseSensitive(): void
    {
        $st = $this->pdo->prepare(
            'SELECT collation_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?'
        );
        $st->execute(['definition_ports', 'port_key']);
        $this->assertSame('ascii_bin', $st->fetchColumn());
        $d = $this->addDefinition($this->addUser('a'));
        $this->addPort($d, 'abcdefabcdefabcd');
        $this->addPort($d, 'ABCDEFABCDEFABCD');
        $this->assertSame(2, $this->rows('definition_ports'));
    }

    public function testPortDirectionColumnDefaultsToNone(): void
    {
        $st = $this->pdo->prepare(
            'SELECT column_type AS t, is_nullable AS n, column_default AS d FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?'
        );
        $st->execute(['definition_ports', 'direction']);
        $col = $st->fetch(\PDO::FETCH_ASSOC);
        $this->assertIsArray($col);
        $this->assertSame('varchar(8)', strtolower((string) $col['t']));
        $this->assertSame('NO', $col['n']);
        $this->assertSame('none', $col['d']);
        // 向きを書かずに入れた行（すでにある行と同じ）は none
        $d = $this->addDefinition($this->addUser('a'));
        $this->addPort($d, '0123456789abcdef');
        $this->assertSame('none', $this->pdo->query('SELECT direction FROM definition_ports')->fetchColumn());
    }

    public function testGenericKeyColumnIsUniqueAsciiBin(): void
    {
        $st = $this->pdo->prepare(
            'SELECT column_type AS t, is_nullable AS n, collation_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?'
        );
        $st->execute(['definitions', 'generic_key']);
        $col = $st->fetch(\PDO::FETCH_ASSOC);
        $this->assertIsArray($col);
        $this->assertSame('varchar(40)', strtolower((string) $col['t']));
        $this->assertSame('YES', $col['n']);
        $this->assertSame('ascii_bin', $col['c']);
        $st = $this->pdo->prepare(
            'SELECT non_unique FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?'
        );
        $st->execute(['definitions', 'uq_definitions_generic_key']);
        $this->assertSame(0, (int) $st->fetchColumn());

        $a = $this->addUser('a');
        $d1 = $this->addDefinition($a);
        $d2 = $this->addDefinition($a);
        // 値の無い行（ふつうの定義）は、いくつあってもよい
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn());
        $this->pdo->prepare('UPDATE definitions SET generic_key = ? WHERE id = ?')->execute(['cable-hdmi', $d1]);
        $this->expectException(\PDOException::class);
        $this->pdo->prepare('UPDATE definitions SET generic_key = ? WHERE id = ?')->execute(['cable-hdmi', $d2]);
    }

    public function testGenericOwnerRowIsSeededOnce(): void
    {
        $rows = $this->pdo->query("SELECT email, name, picture_url, suspended_at, created_at, last_login_at FROM users WHERE google_sub = 'app:generic'")
            ->fetchAll(\PDO::FETCH_ASSOC);
        $this->assertSame([[
            'email' => '', 'name' => 'アプリ', 'picture_url' => null, 'suspended_at' => null,
            'created_at' => '2026-12-26 00:00:00', 'last_login_at' => '2026-12-26 00:00:00',
        ]], $rows);
        // もう一度流しても、増えない
        $sql = file_get_contents(__DIR__ . '/../../migrations/0019_seed_app_user.sql');
        $this->assertIsString($sql);
        $this->pdo->exec($sql);
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE google_sub = 'app:generic'")->fetchColumn());
        $this->assertSame(1, $this->rows('users'));
    }
}
