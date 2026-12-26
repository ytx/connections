<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\GenericCatalog;

/** 汎用の定義を、一覧に合わせる処理 */
final class GenericCatalogTest extends ApiCase
{
    /** @param list<array{key:string, input:array<string,mixed>}>|null $entries null ならファイルの一覧 */
    private function sync(?array $entries = null): array
    {
        $catalog = new GenericCatalog($this->pdo, $this->definitionsRepo(), $entries === null ? null : fn (): array => $entries);
        return $catalog->sync();
    }

    /** @return array<string,array{id:int, owner_id:int, version:int, updated_at:string, hidden_at:?string}> generic_key → 行 */
    private function generic(): array
    {
        $out = [];
        foreach ($this->pdo->query('SELECT id, owner_id, generic_key, version, updated_at, hidden_at FROM definitions WHERE generic_key IS NOT NULL') as $r) {
            $out[(string) $r['generic_key']] = [
                'id' => (int) $r['id'],
                'owner_id' => (int) $r['owner_id'],
                'version' => (int) $r['version'],
                'updated_at' => (string) $r['updated_at'],
                'hidden_at' => $r['hidden_at'] === null ? null : (string) $r['hidden_at'],
            ];
        }
        ksort($out);
        return $out;
    }

    /** @return array<string,int> port_key → 行の id */
    private function portIds(int $definitionId): array
    {
        $st = $this->pdo->prepare('SELECT port_key, id FROM definition_ports WHERE definition_id = ?');
        $st->execute([$definitionId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_KEY_PAIR));
    }

    private function appUserId(): int
    {
        return (int) $this->pdo->query("SELECT id FROM users WHERE google_sub = 'app:generic'")->fetchColumn();
    }

    public function testFirstSyncCreatesEveryEntryOwnedByTheApp(): void
    {
        $entries = GenericCatalog::entries();
        $this->assertSame(['created' => count($entries), 'updated' => 0, 'hidden' => 0], $this->sync());
        $rows = $this->generic();
        $this->assertSame(count($entries), $this->rows('definitions'));
        $keys = array_column($entries, 'key');
        sort($keys);
        $this->assertSame($keys, array_keys($rows));
        foreach ($rows as $r) {
            $this->assertSame($this->appUserId(), $r['owner_id']);
            $this->assertSame(1, $r['version']);
            $this->assertNull($r['hidden_at']);
        }
        $ports = array_sum(array_map(static fn (array $e): int => count($e['input']['ports']), $entries));
        $this->assertSame($ports, $this->rows('definition_ports'));
        // ポートの識別子は、ファイルに書いた固定の値
        $first = $entries[0];
        $this->assertSame(
            array_column($first['input']['ports'], 'port_key'),
            array_column($this->definitionsRepo()->find($rows[$first['key']]['id'])['ports'], 'port_key'),
        );
    }

    public function testSecondSyncChangesNothing(): void
    {
        $this->sync();
        $before = $this->generic();
        $definitions = $this->rows('definitions');
        $ports = $this->pdo->query('SELECT id, definition_id, port_key, position FROM definition_ports ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
        $this->clock->advance(3600);
        $this->assertSame(['created' => 0, 'updated' => 0, 'hidden' => 0], $this->sync());
        $this->assertSame($before, $this->generic());
        $this->assertSame($definitions, $this->rows('definitions'));
        $this->assertSame($ports, $this->pdo->query('SELECT id, definition_id, port_key, position FROM definition_ports ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
    }

    public function testChangedNameUpdatesOnlyThatDefinition(): void
    {
        $entries = GenericCatalog::entries();
        $this->sync($entries);
        $before = $this->generic();
        $this->clock->advance(60);
        $entries[3]['input']['name'] .= '（改）';
        $this->assertSame(['created' => 0, 'updated' => 1, 'hidden' => 0], $this->sync($entries));
        $after = $this->generic();
        $changed = $entries[3]['key'];
        foreach ($after as $key => $r) {
            if ($key === $changed) {
                $this->assertSame($before[$key]['version'] + 1, $r['version']);
                $this->assertSame('2026-01-01 00:01:00', $r['updated_at']);
            } else {
                $this->assertSame($before[$key], $r, $key);
            }
        }
        $this->assertSame($entries[3]['input']['name'], $this->definitionsRepo()->find($after[$changed]['id'])['name']);
    }

    public function testAddedPortKeepsTheExistingPortRows(): void
    {
        $entries = GenericCatalog::entries();
        $this->sync($entries);
        $key = $entries[0]['key'];
        $id = $this->generic()[$key]['id'];
        $portsBefore = $this->portIds($id);
        $entries[0]['input']['ports'][] = ['port_key' => 'abcdefabcdefabcd', 'label' => '', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => '', 'direction' => 'none'];
        $this->assertSame(['created' => 0, 'updated' => 1, 'hidden' => 0], $this->sync($entries));
        $this->assertSame(2, $this->generic()[$key]['version']);
        $portsAfter = $this->portIds($id);
        $this->assertCount(count($portsBefore) + 1, $portsAfter);
        foreach ($portsBefore as $portKey => $rowId) {
            $this->assertSame($rowId, $portsAfter[$portKey]);
        }
        $this->assertArrayHasKey('abcdefabcdefabcd', $portsAfter);
    }

    public function testRemovedEntryIsHiddenThenRestored(): void
    {
        $entries = GenericCatalog::entries();
        $this->sync($entries);
        $removed = array_pop($entries);
        $this->clock->advance(120);
        $this->assertSame(['created' => 0, 'updated' => 0, 'hidden' => 1], $this->sync($entries));
        $row = $this->generic()[$removed['key']];
        $this->assertSame('2026-01-01 00:02:00', $row['hidden_at']);
        $this->assertSame(count($entries) + 1, $this->rows('definitions'));
        // 隠したものを、もう一度は数えない
        $this->assertSame(['created' => 0, 'updated' => 0, 'hidden' => 0], $this->sync($entries));
        // 一覧に戻すと、隠すのをやめる（内容は同じなので、版番号は変わらない）
        $entries[] = $removed;
        $this->assertSame(['created' => 0, 'updated' => 1, 'hidden' => 0], $this->sync($entries));
        $restored = $this->generic()[$removed['key']];
        $this->assertNull($restored['hidden_at']);
        $this->assertSame($row['version'], $restored['version']);
        $this->assertSame(['created' => 0, 'updated' => 0, 'hidden' => 0], $this->sync($entries));
    }

    public function testMissingOwnerThrowsAndWritesNothing(): void
    {
        $this->pdo->exec("DELETE FROM users WHERE google_sub = 'app:generic'");
        try {
            $this->sync();
            $this->fail('例外が出ない');
        } catch (\RuntimeException) {
            $this->addToAssertionCount(1);
        }
        $this->assertSame(0, $this->rows('definitions'));
        $this->assertSame(0, $this->rows('definition_ports'));
        $this->expectException(\RuntimeException::class);
        $this->definitionsRepo()->genericOwnerId();
    }

    public function testGenericOwnerId(): void
    {
        $this->assertSame($this->appUserId(), $this->definitionsRepo()->genericOwnerId());
    }

    public function testGenericCablesAreVisibleTwoPortCablesInKeyOrder(): void
    {
        $entries = GenericCatalog::entries();
        $this->sync($entries);
        $cables = $this->definitionsRepo()->genericCables();
        $expected = array_values(array_filter($entries, static fn (array $e): bool => $e['input']['kind'] === 'cable'));
        $keys = array_column($expected, 'key');
        sort($keys, SORT_STRING);
        $this->assertSame($keys, array_column($cables, 'generic_key'));
        $rows = $this->generic();
        $hdmi = array_values(array_filter($cables, static fn (array $c): bool => $c['generic_key'] === 'cable-hdmi'))[0];
        $this->assertSame([
            'id' => $rows['cable-hdmi']['id'],
            'generic_key' => 'cable-hdmi',
            'ports' => [['shape' => 'hdmi', 'gender' => 'male'], ['shape' => 'hdmi', 'gender' => 'male']],
        ], $hdmi);
        $power = array_values(array_filter($cables, static fn (array $c): bool => $c['generic_key'] === 'cable-power-c13'))[0];
        $this->assertSame([['shape' => 'ac', 'gender' => 'male'], ['shape' => 'iec-c13-c14', 'gender' => 'female']], $power['ports']);

        // 隠したもの、ポートが 2 個でないものは入らない
        $withoutHdmi = array_values(array_filter($entries, static fn (array $e): bool => $e['key'] !== 'cable-hdmi'));
        foreach ($withoutHdmi as &$e) {
            if ($e['key'] === 'cable-lan') {
                $e['input']['ports'][] = ['port_key' => 'abcdefabcdefabcd', 'label' => '', 'shape' => 'rj45', 'gender' => 'male', 'standard' => '', 'direction' => 'none'];
            }
        }
        unset($e);
        $this->sync($withoutHdmi);
        $keys = array_column($this->definitionsRepo()->genericCables(), 'generic_key');
        $this->assertNotContains('cable-hdmi', $keys);
        $this->assertNotContains('cable-lan', $keys);
        $this->assertCount(count($expected) - 2, $keys);
    }

    public function testOrdinaryUserCannotBeTheOwnerOfCables(): void
    {
        // ふつうの利用者のケーブルは、汎用のケーブルに入らない
        $a = $this->login('a@example.com');
        $this->create($a['cookies'], ['kind' => 'cable', 'ports' => [
            ['label' => 'A', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => ''],
            ['label' => 'B', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => ''],
        ]]);
        $this->assertSame([], $this->definitionsRepo()->genericCables());
    }
}
