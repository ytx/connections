<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionController;
use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\SourceUnavailable;
use App\Http\Response;

/** 写し、差分、取り込み。A が持ち主、B が取り込む人 */
final class ImportEndpointTest extends ApiCase
{
    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->loginAs('a');
        $this->b = $this->loginAs('b');
    }

    /** @param array<string,mixed> $detail @return array<string,mixed> PUT の本文（読んだ内容そのまま） */
    private function bodyOf(array $detail): array
    {
        $body = array_intersect_key($detail, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = $detail['ports'];
        return $body;
    }

    /** @param array<string,string> $cookies @param array<string,mixed> $over @return array<string,mixed> 直した後の Detail */
    private function edit(array $cookies, int $id, array $over): array
    {
        $now = $this->get($cookies, $id);
        $res = $this->call('PUT', "/definitions/$id", array_replace($this->bodyOf($now), $over), $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }

    /** A が登録して、公開中にした定義（ほかの人が見る・写す・取り込むには、公開中であること） @return array<string,mixed> */
    private function original(): array
    {
        $d = $this->create($this->a['cookies']);
        $this->publishForTest($d['id']);
        return $this->get($this->a['cookies'], $d['id']);
    }

    /**
     * 公開中の定義を直して、もう一度公開中にする（中身を変える保存で、確認待ちに戻るため）
     *
     * @param array<string,string> $cookies @param array<string,mixed> $over @return array<string,mixed> 直した後の Detail
     */
    private function editPublished(array $cookies, int $id, array $over): array
    {
        $d = $this->edit($cookies, $id, $over);
        $this->publishForTest($id);
        return $d;
    }

    /** @param array<string,string> $cookies @return array<string,mixed> */
    private function get(array $cookies, int $id): array
    {
        $res = $this->call('GET', "/definitions/$id", null, $cookies);
        $this->assertSame(200, $res->status);
        return $res->body['definition'];
    }

    /** @param array<string,string> $cookies */
    private function copy(array $cookies, int $id): Response
    {
        return $this->call('POST', "/definitions/$id/copy", null, $cookies);
    }

    /** @param array<string,string> $cookies @return array<string,mixed> 写しの Detail */
    private function copied(array $cookies, int $id): array
    {
        $res = $this->copy($cookies, $id);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }

    /** @param array<string,string> $cookies */
    private function diff(array $cookies, int $id, mixed $other): Response
    {
        return $this->call('GET', "/definitions/$id/diff", null, $cookies, ['other' => $other]);
    }

    /**
     * @param array<string,string> $cookies
     * @param array<string,mixed> $selection
     */
    private function merge(array $cookies, int $id, int $version, int $otherId, int $otherVersion, array $selection = []): Response
    {
        return $this->call('POST', "/definitions/$id/merge", array_replace([
            'version' => $version, 'other_id' => $otherId, 'other_version' => $otherVersion,
            'fields' => [], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => [],
        ], $selection), $cookies);
    }

    private function hide(int $id): void
    {
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $id]);
    }

    private function importCount(int $id): int
    {
        $st = $this->pdo->prepare('SELECT import_count FROM definitions WHERE id = ?');
        $st->execute([$id]);
        return (int) $st->fetchColumn();
    }

    public function testCopy(): void
    {
        $orig = $this->original();
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);   // 版番号 2
        $this->clock->advance(60);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->assertNotSame($orig['id'], $c['id']);
        $this->assertTrue($c['mine']);
        $this->assertSame(1, $c['version']);
        $this->assertSame(['id' => $orig['id'], 'version' => 2, 'latest_version' => 2, 'has_update' => false, 'generic' => false], $c['source']);
        $this->assertSame(array_column($orig['ports'], 'port_key'), array_column($c['ports'], 'port_key'));
        $this->assertSame($orig['ports'], $c['ports']);
        $this->assertSame(['in', 'none'], array_column($c['ports'], 'direction'));
        foreach ([...DefinitionInput::FIELDS] as $f) {
            $this->assertSame($orig[$f], $c[$f], $f);
        }
        $this->assertSame(0, $c['import_count']);
        $this->assertSame(1, $this->importCount($orig['id']));
        $this->assertSame(1, $this->get($this->a['cookies'], $orig['id'])['import_count']);
        // 写しの行の持ち主は B
        $st = $this->pdo->prepare('SELECT owner_id FROM definitions WHERE id = ?');
        $st->execute([$c['id']]);
        $this->assertSame($this->b['id'], (int) $st->fetchColumn());
    }

    public function testCopyOwnIs409(): void
    {
        $orig = $this->original();
        $this->assertError($this->copy($this->a['cookies'], $orig['id']), 409, 'OWN_DEFINITION');
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(0, $this->importCount($orig['id']));
    }

    public function testCopyHiddenIs404(): void
    {
        $orig = $this->original();
        $this->hide($orig['id']);
        $this->assertError($this->copy($this->b['cookies'], $orig['id']), 404, 'NOT_FOUND');
        $this->assertSame(1, $this->rows('definitions'));
    }

    public function testCopyMissingIs404(): void
    {
        $this->assertError($this->copy($this->b['cookies'], 999999), 404, 'NOT_FOUND');
        $this->assertError($this->copy($this->b['cookies'], 0), 404, 'NOT_FOUND');
        $this->assertError($this->call('POST', '/definitions/abc/copy', null, $this->b['cookies']), 404, 'NOT_FOUND');
    }

    public function testNeedsLogin(): void
    {
        $orig = $this->original();
        $id = $orig['id'];
        $this->assertError($this->call('POST', "/definitions/$id/copy"), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('GET', "/definitions/$id/diff", null, [], ['other' => '1']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('POST', "/definitions/$id/merge", ['version' => 1]), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, $this->rows('definitions'));
    }

    public function testCreateCopyWithMissingSourceThrowsAndAddsNothing(): void
    {
        $defs = $this->definitionsRepo();
        try {
            $defs->createCopy($this->b['id'], 999999);
            $this->fail('例外が出ない');
        } catch (SourceUnavailable) {
        }
        $this->assertSame(0, $this->rows('definitions'));
        $this->assertSame(0, $this->rows('definition_ports'));
    }

    public function testCreateCopyWithHiddenSourceThrowsAndAddsNothing(): void
    {
        $orig = $this->original();
        $this->hide($orig['id']);
        $defs = $this->definitionsRepo();
        try {
            $defs->createCopy($this->b['id'], $orig['id']);
            $this->fail('例外が出ない');
        } catch (SourceUnavailable) {
        }
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(2, $this->rows('definition_ports'));
        $this->assertSame(0, $this->importCount($orig['id']));
    }

    public function testCopyReadsSourceInsideTransaction(): void
    {
        $orig = $this->original();
        $defs = $this->definitionsRepo();
        // 元を直した後に写す。写しの内容と覚える版番号は、どちらも直した後のもの
        $edited = $this->editPublished($this->a['cookies'], $orig['id'], [
            'name' => '直した',
            'ports' => [['label' => '足した', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => ''], ...$orig['ports']],
        ]);
        $this->assertSame(2, $edited['version']);
        $newId = $defs->createCopy($this->b['id'], $orig['id']);
        $copy = $defs->find($newId);
        $this->assertNotNull($copy);
        $this->assertSame($this->b['id'], $copy['owner_id']);
        $this->assertSame($orig['id'], $copy['source_definition_id']);
        $this->assertSame(2, $copy['source_version']);
        $this->assertSame(1, $copy['version']);
        $this->assertSame('直した', $copy['name']);
        // find() のポートには行の id がある（写しは新しい行）。内容は、id を除いて比べる
        $this->assertSame($edited['ports'], DefinitionController::publicPorts($copy['ports']));
        foreach (DefinitionInput::FIELDS as $f) {
            $this->assertSame($edited[$f], $copy[$f], $f);
        }
        $this->assertSame(1, $this->importCount($orig['id']));
    }

    public function testCopyTwiceMakesTwoCopies(): void
    {
        $orig = $this->original();
        $c1 = $this->copied($this->b['cookies'], $orig['id']);
        $c2 = $this->copied($this->b['cookies'], $orig['id']);
        $this->assertNotSame($c1['id'], $c2['id']);
        $this->assertSame(3, $this->rows('definitions'));
        $this->assertSame(2, $this->importCount($orig['id']));
        // 取り込み元の持ち主に見えるのは、公開中の写しだけ
        $this->assertSame([], $this->get($this->a['cookies'], $orig['id'])['copies']);
        $this->publishForTest($c1['id']);
        $this->publishForTest($c2['id']);
        $seenByA = $this->get($this->a['cookies'], $orig['id']);
        $this->assertCount(2, $seenByA['copies']);
        $this->assertEqualsCanonicalizing([$c1['id'], $c2['id']], array_column($seenByA['copies'], 'id'));
        $seenByB = $this->get($this->b['cookies'], $orig['id']);
        $this->assertSame([$c1['id'], $c2['id']], $seenByB['my_copy_ids']);
    }

    public function testCopyLimit(): void
    {
        $orig = $this->original();
        $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, \'device\', \'\', \'\', \'Dock\', \'\', \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([Definitions::MAX_PER_OWNER, $this->b['id']]);
        $this->assertError($this->copy($this->b['cookies'], $orig['id']), 409, 'TOO_MANY');
        $this->assertSame(0, $this->importCount($orig['id']));
        $this->assertSame(Definitions::MAX_PER_OWNER + 1, $this->rows('definitions'));
        $this->assertSame(2, $this->rows('definition_ports'));
    }

    public function testHasUpdateAfterSourceChanges(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $expected = ['id' => $orig['id'], 'version' => 1, 'latest_version' => 2, 'has_update' => true, 'generic' => false];
        $this->assertSame($expected, $this->get($this->b['cookies'], $c['id'])['source']);
        $list = $this->call('GET', '/definitions', null, $this->b['cookies'])->body['definitions'];
        $this->assertSame($expected, array_column($list, 'source', 'id')[$c['id']]);
    }

    public function testDiffShowsSourceChanges(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], [
            'name' => '直した',
            'ports' => [...$orig['ports'], ['label' => '出力 2', 'shape' => 'usb-a', 'gender' => 'female', 'standard' => '']],
        ]);
        $c = $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);

        $res = $this->diff($this->b['cookies'], $c['id'], (string) $orig['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['mine', 'other', 'is_source', 'diff'], array_keys($res->body));
        $this->assertSame(['id' => $c['id'], 'version' => 2], $res->body['mine']);
        $this->assertSame([
            'id' => $orig['id'], 'version' => 2, 'kind' => 'device', 'maker' => 'Anker', 'model' => 'A8381', 'name' => '直した',
        ], $res->body['other']);
        $this->assertTrue($res->body['is_source']);
        $diff = $res->body['diff'];
        $this->assertSame([
            ['field' => 'name', 'mine' => 'USB ハブ', 'other' => '直した'],
            ['field' => 'memo', 'mine' => 'B のメモ', 'other' => "机の下\n左側"],
        ], $diff['fields']);
        $this->assertCount(1, $diff['ports']['added']);
        $this->assertSame($orig['ports'][2], $diff['ports']['added'][0]);
        $this->assertSame([], $diff['ports']['changed']);
        $this->assertSame([], $diff['ports']['missing']);
        $this->assertSame(2, $diff['matched']);
        $this->assertFalse($diff['empty']);
    }

    public function testMergeSelected(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], [
            'name' => '直した',
            'ports' => [...$orig['ports'], ['label' => '出力 2', 'shape' => 'usb-a', 'gender' => 'female', 'standard' => '']],
        ]);
        $c = $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);   // 版番号 2

        $res = $this->merge($this->b['cookies'], $c['id'], 2, $orig['id'], 2, [
            'fields' => ['name'], 'add_ports' => [$orig['ports'][2]['port_key']],
        ]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['definition'], array_keys($res->body));
        $d = $res->body['definition'];
        $this->assertSame('直した', $d['name']);
        $this->assertSame('B のメモ', $d['memo']);
        $this->assertSame($orig['ports'], $d['ports']);
        $this->assertSame(3, $d['version']);
        $this->assertSame(['id' => $orig['id'], 'version' => 2, 'latest_version' => 2, 'has_update' => false, 'generic' => false], $d['source']);
        $this->assertSame($d, $this->get($this->b['cookies'], $c['id']));
    }

    public function testDirectionOnlyChangeIsDiffedAndMerged(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $ports = $orig['ports'];
        $ports[1]['direction'] = 'out';
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['ports' => $ports]);
        $this->assertSame(2, $orig['version']);

        $diff = $this->diff($this->b['cookies'], $c['id'], (string) $orig['id'])->body['diff'];
        $this->assertSame([], $diff['fields']);
        $this->assertSame([
            ['port_key' => $orig['ports'][1]['port_key'], 'mine' => $c['ports'][1], 'other' => $orig['ports'][1]],
        ], $diff['ports']['changed']);

        $res = $this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2, ['update_ports' => [$orig['ports'][1]['port_key']]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['in', 'out'], array_column($res->body['definition']['ports'], 'direction'));
        $this->assertSame(2, $res->body['definition']['version']);
        $this->assertSame($orig['ports'], $res->body['definition']['ports']);
    }

    public function testMergeNothingStillAdvancesSourceVersion(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->clock->advance(60);

        $res = $this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $d = $res->body['definition'];
        $this->assertSame(1, $d['version']);
        $this->assertSame('USB ハブ', $d['name']);
        $this->assertSame($c['updated_at'], $d['updated_at']);
        $this->assertSame($c['ports'], $d['ports']);
        $this->assertSame(['id' => $orig['id'], 'version' => 2, 'latest_version' => 2, 'has_update' => false, 'generic' => false], $d['source']);
    }

    public function testMergeFromNonSourceKeepsSource(): void
    {
        $c3 = $this->loginAs('c');
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $theirs = $this->create($c3['cookies'], ['name' => 'C の定義']);
        $this->publishForTest($theirs['id']);
        $this->editPublished($this->a['cookies'], $orig['id'], ['memo' => 'A が直した']);   // A の定義は版番号 2

        $diff = $this->diff($this->b['cookies'], $c['id'], (string) $theirs['id']);
        $this->assertSame(200, $diff->status);
        $this->assertFalse($diff->body['is_source']);

        $res = $this->merge($this->b['cookies'], $c['id'], 1, $theirs['id'], 1, ['fields' => ['name']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $d = $res->body['definition'];
        $this->assertSame('C の定義', $d['name']);
        $this->assertSame(2, $d['version']);
        $this->assertSame(['id' => $orig['id'], 'version' => 1, 'latest_version' => 2, 'has_update' => true, 'generic' => false], $d['source']);
    }

    public function testMergeWithStaleOtherVersionIs409(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->assertSame(200, $this->diff($this->b['cookies'], $c['id'], (string) $orig['id'])->status);
        $this->editPublished($this->a['cookies'], $orig['id'], ['name' => 'もう一度直した']);   // 版番号 3
        $before = $this->get($this->b['cookies'], $c['id']);

        $this->assertError($this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2, ['fields' => ['name']]), 409, 'OTHER_CHANGED');
        $after = $this->get($this->b['cookies'], $c['id']);
        $this->assertSame($before, $after);
        $this->assertSame('USB ハブ', $after['name']);
        $this->assertSame(1, $after['source']['version']);
    }

    public function testMergeWithStaleOwnVersionIs409(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $c = $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);   // 版番号 2

        $this->assertError($this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2, ['fields' => ['name']]), 409, 'VERSION_CONFLICT');
        $this->assertSame($c, $this->get($this->b['cookies'], $c['id']));
    }

    public function testMergeIntoOthersIs403(): void
    {
        $orig = $this->original();
        $mine = $this->create($this->b['cookies'], ['name' => 'B の']);
        $this->assertError($this->merge($this->b['cookies'], $orig['id'], 1, $mine['id'], 1, ['fields' => ['name']]), 403, 'FORBIDDEN');
        $this->assertSame($orig, $this->get($this->a['cookies'], $orig['id']));
    }

    public function testDiffOfOthersIs403(): void
    {
        $orig = $this->original();
        $mine = $this->create($this->b['cookies'], ['name' => 'B の']);
        $this->assertError($this->diff($this->b['cookies'], $orig['id'], (string) $mine['id']), 403, 'FORBIDDEN');
    }

    public function testMergeFromHiddenIs404(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->hide($orig['id']);
        $this->assertError($this->diff($this->b['cookies'], $c['id'], (string) $orig['id']), 404, 'NOT_FOUND');
        $this->assertError($this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2, ['fields' => ['name']]), 404, 'NOT_FOUND');
        $this->assertError($this->merge($this->b['cookies'], $c['id'], 1, 999999, 1), 404, 'NOT_FOUND');
        $this->assertSame($c['name'], $this->get($this->b['cookies'], $c['id'])['name']);
    }

    public function testDiffWithSelfIs422(): void
    {
        $mine = $this->create($this->b['cookies']);
        $res = $this->diff($this->b['cookies'], $mine['id'], (string) $mine['id']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertArrayHasKey('other', $res->body['error']['fields']);
        $res = $this->merge($this->b['cookies'], $mine['id'], 1, $mine['id'], 1);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertArrayHasKey('other_id', $res->body['error']['fields']);
    }

    public function testDiffWithNonNumericOtherIs422(): void
    {
        $mine = $this->create($this->b['cookies']);
        foreach (['abc', '', '1.5', '-1', ['1']] as $other) {
            $res = $this->diff($this->b['cookies'], $mine['id'], $other);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertArrayHasKey('other', $res->body['error']['fields']);
        }
        $res = $this->call('GET', '/definitions/' . $mine['id'] . '/diff', null, $this->b['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
    }

    public function testMergeInvalidBodyIs422(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $res = $this->call('POST', '/definitions/' . $c['id'] . '/merge', [
            'version' => '1', 'other_id' => null, 'other_version' => 0, 'fields' => [], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => [],
        ], $this->b['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertEqualsCanonicalizing(['version', 'other_id', 'other_version'], array_keys($res->body['error']['fields']));
        // 差分に無いものを選ぶ
        $res = $this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 1, ['fields' => ['name']]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertArrayHasKey('fields', $res->body['error']['fields']);
        $this->assertSame($c, $this->get($this->b['cookies'], $c['id']));
    }

    public function testReverseDirection(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $c = $this->editPublished($this->b['cookies'], $c['id'], ['name' => 'B が直した']);

        $diff = $this->diff($this->a['cookies'], $orig['id'], (string) $c['id']);
        $this->assertSame(200, $diff->status);
        $this->assertFalse($diff->body['is_source']);
        $res = $this->merge($this->a['cookies'], $orig['id'], 1, $c['id'], 2, ['fields' => ['name']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('B が直した', $res->body['definition']['name']);
        $this->assertNull($res->body['definition']['source']);
        $this->assertNull($this->get($this->a['cookies'], $orig['id'])['source']);
    }

    public function testSourceDeletedClearsSource(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->assertSame(200, $this->call('DELETE', '/definitions/' . $orig['id'], null, $this->a['cookies'])->status);
        $after = $this->get($this->b['cookies'], $c['id']);
        $this->assertNull($after['source']);
        $this->assertSame($c['ports'], $after['ports']);
    }

    public function testOwnerDeletesAccountKeepsCopies(): void
    {
        $orig = $this->original();
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->assertSame(200, $this->call('DELETE', '/account', null, $this->a['cookies'])->status);
        $after = $this->get($this->b['cookies'], $c['id']);
        $this->assertNull($after['source']);
        $this->assertSame($c['name'], $after['name']);
        $this->assertSame(1, $this->rows('definitions'));
    }

    public function testResponsesHideOwner(): void
    {
        $orig = $this->original();
        $copy = $this->copy($this->b['cookies'], $orig['id']);
        $this->assertSame(201, $copy->status);
        $c = $copy->body['definition'];
        $orig = $this->editPublished($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $diff = $this->diff($this->b['cookies'], $c['id'], (string) $orig['id']);
        $this->assertSame(200, $diff->status);
        $merge = $this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2, ['fields' => ['name']]);
        $this->assertSame(200, $merge->status);
        foreach ([$copy, $diff, $merge] as $res) {
            $json = json_encode($res->body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            $this->assertStringNotContainsString('owner', $json);
            $this->assertStringNotContainsString($this->a['public_id'], $json);
            $this->assertStringNotContainsString('public_id', $json);
            $this->assertStringNotContainsString('"user', $json);
        }
    }
}
