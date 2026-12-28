<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\TooManyDefinitions;
use App\Definitions\VersionConflict;

final class DefinitionEndpointTest extends ApiCase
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

    private function definitions(): Definitions
    {
        return $this->definitionsRepo();
    }

    /** @param array<string,mixed> $detail @return array<string,mixed> PUT の本文（読んだ内容そのまま） */
    private function bodyOf(array $detail): array
    {
        $body = array_intersect_key($detail, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = $detail['ports'];
        return $body;
    }

    public function testCreateIgnoresGivenPortKeys(): void
    {
        $given = ['0123456789abcdef', 'fedcba9876543210'];
        $sample = $this->sample();
        foreach ($given as $i => $key) {
            $sample['ports'][$i]['port_key'] = $key;
        }
        $res = $this->call('POST', '/definitions', $sample, $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $keys = array_column($res->body['definition']['ports'], 'port_key');
        $this->assertCount(2, $keys);
        foreach ($keys as $key) {
            $this->assertMatchesRegularExpression('/\A[0-9a-f]{16}\z/', $key);
            $this->assertNotContains($key, $given);
        }
    }

    public function testNeedsLogin(): void
    {
        $id = $this->create($this->a['cookies'])['id'];
        foreach ([
            ['GET', '/definitions', null],
            ['POST', '/definitions', $this->sample()],
            ['GET', "/definitions/$id", null],
            ['PUT', "/definitions/$id", $this->sample(['version' => 1])],
            ['DELETE', "/definitions/$id", null],
            ['GET', '/catalog', null],
        ] as [$method, $path, $body]) {
            $this->assertError($this->call($method, $path, $body), 401, 'UNAUTHENTICATED');
        }
        $this->assertSame(1, $this->rows('definitions'));
    }

    public function testCreateAndGet(): void
    {
        $res = $this->call('POST', '/definitions', $this->sample(), $this->a['cookies']);
        $this->assertSame(201, $res->status);
        $d = $res->body['definition'];
        $this->assertSame([
            'id', 'kind', 'maker', 'model', 'name', 'version', 'updated_at', 'import_count', 'mine', 'generic', 'hidden', 'source', 'my_copy_ids',
            'purchase_url', 'manual_url', 'memo', 'width_cm', 'depth_cm', 'height_cm', 'cable_length_cm', 'ports', 'copies',
            'item_count', 'publish',
        ], array_keys($d));
        $this->assertSame(['state' => 'private', 'reason' => null], $d['publish']);
        $this->assertSame(0, $d['item_count']);
        $this->assertIsInt($d['id']);
        $this->assertSame(1, $d['version']);
        $this->assertTrue($d['mine']);
        $this->assertFalse($d['hidden']);
        $this->assertNull($d['source']);
        $this->assertSame([], $d['my_copy_ids']);
        $this->assertSame([], $d['copies']);
        $this->assertSame(0, $d['import_count']);
        $this->assertSame('2026-01-01T00:00:00Z', $d['updated_at']);
        $this->assertSame('USB ハブ', $d['name']);
        $this->assertSame("机の下\n左側", $d['memo']);
        $this->assertSame(12.5, $d['width_cm']);
        $this->assertSame(4.0, $d['depth_cm']);
        $this->assertNull($d['height_cm']);
        $this->assertCount(2, $d['ports']);
        foreach ($d['ports'] as $p) {
            $this->assertSame(['port_key', 'label', 'shape', 'gender', 'standard', 'direction'], array_keys($p));
            $this->assertMatchesRegularExpression('/\A[0-9a-f]{16}\z/', $p['port_key']);
        }
        $this->assertSame(['入力', '出力 1'], array_column($d['ports'], 'label'));
        $this->assertSame(['in', 'none'], array_column($d['ports'], 'direction'));

        $get = $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies']);
        $this->assertSame(200, $get->status);
        $this->assertSame($d, $get->body['definition']);
    }

    /** 製品名が空（型番だけ）の定義。応答、一覧、探す、差分、写し、取り込みが、どれも通る */
    public function testDefinitionWithoutName(): void
    {
        $unnamedPorts = [
            ['label' => '', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => ' ', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
        ];
        $d = $this->create($this->a['cookies'], ['maker' => 'Acme', 'model' => 'ABC-1', 'name' => '', 'ports' => $unnamedPorts]);
        $this->assertSame('', $d['name']);
        $this->assertSame('ABC-1', $d['model']);
        $this->assertSame(['', ''], array_column($d['ports'], 'label'));

        $get = $this->call('GET', "/definitions/{$d['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $get->status);
        $this->assertSame('', $get->body['definition']['name']);

        $list = $this->call('GET', '/definitions', null, $this->a['cookies']);
        $this->assertSame(200, $list->status);
        $this->assertSame('', $list->body['definitions'][0]['name']);

        $this->publishForTest($d['id']);   // ほかの人が探す・写す・取り込むのは、公開中の定義
        $found = $this->call('GET', '/catalog', null, $this->b['cookies'], ['q' => 'ABC-1']);
        $this->assertSame(200, $found->status);
        $this->assertSame([$d['id']], array_column($found->body['definitions'], 'id'));
        $this->assertSame('', $found->body['definitions'][0]['name']);

        // 写しを作り、名前のある自分の定義との差分を見て、取り込む
        $copy = $this->call('POST', "/definitions/{$d['id']}/copy", null, $this->b['cookies']);
        $this->assertSame(201, $copy->status, json_encode($copy->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('', $copy->body['definition']['name']);
        $named = $this->create($this->b['cookies'], ['model' => '', 'name' => '名前あり']);
        $diff = $this->call('GET', "/definitions/{$named['id']}/diff", null, $this->b['cookies'], ['other' => (string) $d['id']]);
        $this->assertSame(200, $diff->status, json_encode($diff->body, JSON_UNESCAPED_UNICODE) ?: '');
        $fields = array_column($diff->body['diff']['fields'], null, 'field');
        $this->assertSame(['field' => 'name', 'mine' => '名前あり', 'other' => ''], $fields['name']);
        // 型番を取らずに名前（空）だけを取り込むと、両方が空になるので 422（何も変えない）
        $merge = fn (array $fields): \App\Http\Response => $this->call('POST', "/definitions/{$named['id']}/merge", [
            'version' => 1, 'other_id' => $d['id'], 'other_version' => 1,
            'fields' => $fields, 'add_ports' => [], 'update_ports' => [], 'remove_ports' => [],
        ], $this->b['cookies']);
        $res = $merge(['name']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame('型番か製品名の、どちらかを入れてください', $res->body['error']['fields']['name']);
        $res = $merge(['model', 'name']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ABC-1', ''], [$res->body['definition']['model'], $res->body['definition']['name']]);
    }

    public function testCreateWithoutModelAndName(): void
    {
        $res = $this->call('POST', '/definitions', $this->sample(['model' => '', 'name' => ' ']), $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['name' => '型番か製品名の、どちらかを入れてください'], $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('definitions'));
    }

    public function testCreateWithDirectionOut(): void
    {
        $d = $this->create($this->a['cookies'], ['ports' => [
            ['label' => 'HDMI 出力', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'out'],
        ]]);
        $this->assertSame('out', $d['ports'][0]['direction']);
        $get = $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies']);
        $this->assertSame('out', $get->body['definition']['ports'][0]['direction']);
        $this->assertSame('out', $this->pdo->query('SELECT direction FROM definition_ports')->fetchColumn());
    }

    public function testOldBodyWithoutDirectionIsNone(): void
    {
        // 向きを送らない古い形の本文も通る
        $d = $this->create($this->a['cookies'], ['ports' => [['label' => 'USB', 'shape' => 'usb-c', 'gender' => 'female', 'standard' => '']]]);
        $this->assertSame('none', $d['ports'][0]['direction']);
        $body = $this->bodyOf($d);
        $body['ports'] = array_map(static fn (array $p): array => array_diff_key($p, ['direction' => true]), $body['ports']);
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['name' => '直した'] + $body, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame('none', $res->body['definition']['ports'][0]['direction']);
    }

    public function testChangingOnlyDirectionBumpsVersion(): void
    {
        $d = $this->create($this->a['cookies']);
        $ports = $d['ports'];
        $ports[1]['direction'] = 'out';
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['ports' => $ports] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(2, $res->body['definition']['version']);
        $this->assertSame(['in', 'out'], array_column($res->body['definition']['ports'], 'direction'));
        $get = $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies']);
        $this->assertSame(['in', 'out'], array_column($get->body['definition']['ports'], 'direction'));
    }

    public function testCreateValidationError(): void
    {
        $res = $this->call('POST', '/definitions', $this->sample(['model' => '', 'name' => '']), $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertArrayHasKey('name', $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('definitions'));
        $this->assertSame(0, $this->rows('definition_ports'));
    }

    public function testListReturnsOnlyMine(): void
    {
        $first = $this->create($this->a['cookies'], ['name' => '古い']);
        $this->clock->advance(60);
        $this->create($this->a['cookies'], ['name' => '新しい', 'ports' => []]);
        $this->create($this->b['cookies'], ['name' => 'B のもの']);
        $res = $this->call('GET', '/definitions', null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $list = $res->body['definitions'];
        $this->assertCount(2, $list);
        $this->assertSame(['新しい', '古い'], array_column($list, 'name'));
        $this->assertSame([0, 2], array_column($list, 'port_count'));
        $this->assertSame([
            'id', 'kind', 'maker', 'model', 'name', 'port_count', 'version', 'updated_at', 'import_count', 'mine', 'generic', 'hidden', 'source', 'my_copy_ids',
            'publish',
        ], array_keys($list[1]));
        $this->assertSame($first['id'], $list[1]['id']);
        $this->assertTrue($list[1]['mine']);
        $this->assertSame([], $list[1]['my_copy_ids']);
    }

    public function testUpdateBumpsVersion(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->clock->advance(90);
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['name' => '新しい名前'] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(2, $res->body['definition']['version']);
        $this->assertSame('新しい名前', $res->body['definition']['name']);
        $this->assertSame('2026-01-01T00:01:30Z', $res->body['definition']['updated_at']);
    }

    public function testUpdateWithoutChangeKeepsVersion(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->clock->advance(90);
        $res = $this->call('PUT', '/definitions/' . $d['id'], $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame($d, $res->body['definition']);
        // 整数で送った大きさも、同じ値なら変わったことにしない
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['depth_cm' => 4] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(1, $res->body['definition']['version']);
    }

    public function testUpdateKeepsPortRowsAndKeys(): void
    {
        $d = $this->create($this->a['cookies'], ['ports' => [
            ['label' => 'P1', 'shape' => 'usb-c', 'gender' => 'female'],
            ['label' => 'P2', 'shape' => 'hdmi', 'gender' => 'female'],
            ['label' => 'P3', 'shape' => 'rj45', 'gender' => 'female'],
        ]]);
        [$p1, $p2, $p3] = $d['ports'];
        $rowIds = $this->pdo->query('SELECT port_key, id FROM definition_ports')->fetchAll(\PDO::FETCH_KEY_PAIR);

        // P2 を消し、P3 を先にし、P1 の表示名を変え、新しいポートを足す
        $ports = [$p3, ['label' => 'P1 改'] + $p1, ['label' => 'P4', 'shape' => 'dc-barrel', 'gender' => 'male']];
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['ports' => $ports] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $got = $res->body['definition']['ports'];
        $this->assertSame(['P3', 'P1 改', 'P4'], array_column($got, 'label'));
        $this->assertSame($p3['port_key'], $got[0]['port_key']);
        $this->assertSame($p1['port_key'], $got[1]['port_key']);
        $this->assertMatchesRegularExpression('/\A[0-9a-f]{16}\z/', $got[2]['port_key']);
        $this->assertNotContains($got[2]['port_key'], [$p1['port_key'], $p2['port_key'], $p3['port_key']]);
        $this->assertSame(2, $res->body['definition']['version']);

        $after = $this->pdo->query('SELECT port_key, id FROM definition_ports')->fetchAll(\PDO::FETCH_KEY_PAIR);
        $this->assertCount(3, $after);
        $this->assertSame($rowIds[$p1['port_key']], $after[$p1['port_key']]);
        $this->assertSame($rowIds[$p3['port_key']], $after[$p3['port_key']]);
        $this->assertArrayNotHasKey($p2['port_key'], $after);
        $positions = $this->pdo->query('SELECT port_key, position FROM definition_ports')->fetchAll(\PDO::FETCH_KEY_PAIR);
        $this->assertSame([0, 1, 2], [$positions[$got[0]['port_key']], $positions[$got[1]['port_key']], $positions[$got[2]['port_key']]]);
    }

    public function testReorderOnlyKeepsVersion(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->clock->advance(90);
        $reversed = array_reverse($d['ports']);
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['ports' => $reversed] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        // 並びは保存するが、版番号と最後に直した日時は変えない
        $this->assertSame(1, $res->body['definition']['version']);
        $this->assertSame($d['updated_at'], $res->body['definition']['updated_at']);
        $this->assertSame($reversed, $res->body['definition']['ports']);
        $this->assertSame($reversed, $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies'])->body['definition']['ports']);

        // 続けて、並び以外を変えると、これまでどおり増える
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['name' => '新しい名前', 'ports' => $reversed, 'version' => 1] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(2, $res->body['definition']['version']);
        $this->assertSame($reversed, $res->body['definition']['ports']);
    }

    public function testUpdateWithStaleVersionIs409(): void
    {
        $d = $this->create($this->a['cookies']);
        $url = '/definitions/' . $d['id'];
        $this->assertSame(200, $this->call('PUT', $url, ['name' => '一回目'] + $this->bodyOf($d), $this->a['cookies'])->status);
        $res = $this->call('PUT', $url, ['name' => '二回目'] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertError($res, 409, 'VERSION_CONFLICT');
        $now = $this->call('GET', $url, null, $this->a['cookies'])->body['definition'];
        $this->assertSame('一回目', $now['name']);
        $this->assertSame(2, $now['version']);
    }

    public function testUpdateWithUnknownPortKeyIs422(): void
    {
        $d = $this->create($this->a['cookies']);
        $ports = $d['ports'];
        $ports[1]['port_key'] = 'ffffffffffffffff';
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['ports' => $ports] + $this->bodyOf($d), $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['ports.1.port_key'], array_keys($res->body['error']['fields']));
        $this->assertSame($d, $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies'])->body['definition']);
    }

    public function testUpdateWithoutVersionIs422(): void
    {
        $d = $this->create($this->a['cookies']);
        $body = $this->bodyOf($d);
        foreach ([null, '1', 1.5, true] as $v) {
            if ($v === null) {
                unset($body['version']);
            } else {
                $body['version'] = $v;
            }
            $res = $this->call('PUT', '/definitions/' . $d['id'], $body, $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertArrayHasKey('version', $res->body['error']['fields']);
        }
        // 入力の誤りと一緒に返す
        $res = $this->call('PUT', '/definitions/' . $d['id'], ['model' => '', 'name' => ''] + $body, $this->a['cookies']);
        $this->assertEqualsCanonicalizing(['name', 'version'], array_keys($res->body['error']['fields']));
    }

    public function testOthersCanReadButNotWrite(): void
    {
        $d = $this->create($this->a['cookies']);
        $url = '/definitions/' . $d['id'];
        // ほかの人が見られるのは、公開中の定義（公開していない定義は 404。PublishEndpointTest）
        $this->publishForTest($d['id']);
        $d = $this->call('GET', $url, null, $this->a['cookies'])->body['definition'];
        $res = $this->call('GET', $url, null, $this->b['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertFalse($res->body['definition']['mine']);
        $this->assertSame($d['ports'], $res->body['definition']['ports']);
        $this->assertError($this->call('PUT', $url, ['name' => '乗っ取り'] + $this->bodyOf($d), $this->b['cookies']), 403, 'FORBIDDEN');
        $this->assertError($this->call('DELETE', $url, null, $this->b['cookies']), 403, 'FORBIDDEN');
        $this->assertSame($d, $this->call('GET', $url, null, $this->a['cookies'])->body['definition']);
    }

    public function testResponseForOthersHidesOwner(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->publishForTest($d['id']);
        $json = (string) json_encode($this->call('GET', '/definitions/' . $d['id'], null, $this->b['cookies'])->body, JSON_UNESCAPED_UNICODE);
        $this->assertStringNotContainsString('owner', $json);
        // 持ち主の番号（public_id）も、内部の id の欄も出ない
        $this->assertStringNotContainsString($this->a['public_id'], $json);
        $this->assertStringNotContainsString('public_id', $json);
        $this->assertStringNotContainsString('"user', $json);
    }

    public function testHiddenDefinitionIsVisibleOnlyToOwner(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->publishForTest($d['id']);   // 公開中でも、隠されたものは、持ち主にだけ見える
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $d['id']]);
        $res = $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertTrue($res->body['definition']['hidden']);
        $this->assertTrue($this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'][0]['hidden']);
        $this->assertError($this->call('GET', '/definitions/' . $d['id'], null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', '/definitions/' . $d['id'], null, $this->b['cookies']), 404, 'NOT_FOUND');
    }

    public function testDelete(): void
    {
        $d = $this->create($this->a['cookies']);
        $other = $this->create($this->a['cookies']);
        $res = $this->call('DELETE', '/definitions/' . $d['id'], null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertError($this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', '/definitions/' . $d['id'], null, $this->a['cookies']), 404, 'NOT_FOUND');
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definition_ports WHERE definition_id = ?');
        $st->execute([$d['id']]);
        $this->assertSame(0, (int) $st->fetchColumn());
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(2, $this->rows('definition_ports'));
        $this->assertSame(200, $this->call('GET', '/definitions/' . $other['id'], null, $this->a['cookies'])->status);
    }

    public function testNonNumericIdIs404(): void
    {
        $this->create($this->a['cookies']);
        foreach (['abc', '0x1', '12345678901234567890', '1e1', '-1', '0', '999'] as $id) {
            foreach (['GET', 'PUT', 'DELETE'] as $method) {
                $body = $method === 'PUT' ? $this->sample(['version' => 1]) : null;
                $this->assertError($this->call($method, "/definitions/$id", $body, $this->a['cookies']), 404, 'NOT_FOUND');
            }
        }
    }

    public function testLimitPerOwner(): void
    {
        $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, \'device\', \'\', \'\', \'Dock\', \'\', \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([Definitions::MAX_PER_OWNER, $this->a['id']]);
        $this->assertSame(500, $this->definitions()->countByOwner($this->a['id']));
        $this->assertError($this->call('POST', '/definitions', $this->sample(), $this->a['cookies']), 409, 'TOO_MANY');
        $this->assertSame(500, $this->rows('definitions'));
        // ほかの人は登録できる
        $this->create($this->b['cookies']);

        // 数えるのは create のトランザクションの中（コントローラの外から呼んでも超えない）
        try {
            $this->definitions()->create($this->a['id'], DefinitionInput::parse($this->sample()));
            $this->fail('TooManyDefinitions が投げられない');
        } catch (TooManyDefinitions) {
        }
        $this->assertSame(500, $this->definitions()->countByOwner($this->a['id']));
    }

    public function testDeleteAccountRemovesDefinitions(): void
    {
        $this->create($this->a['cookies']);
        $this->create($this->b['cookies']);
        $this->assertSame(200, $this->call('DELETE', '/account', null, $this->a['cookies'])->status);
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(2, $this->rows('definition_ports'));
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ?');
        $st->execute([$this->a['id']]);
        $this->assertSame(0, (int) $st->fetchColumn());
    }

    public function testSourceCopiesAndImportCount(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);   // 写せるのは、公開中の定義
        $defs = $this->definitions();
        $copyId = $defs->createCopy($this->b['id'], $orig['id']);
        $hiddenCopyId = $defs->createCopy($this->b['id'], $orig['id']);
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $hiddenCopyId]);
        $row = $defs->find($copyId);
        $this->assertNotNull($row);
        $this->assertSame($orig['id'], $row['source_definition_id']);
        $this->assertSame(1, $row['source_version']);

        // 持ち主には、写しの一覧（公開中のもの。隠されたものは除く）。取り込まれた回数は 2
        $this->publishForTest($copyId);
        $this->publishForTest($hiddenCopyId);
        $mine = $this->call('GET', '/definitions/' . $orig['id'], null, $this->a['cookies'])->body['definition'];
        $this->assertSame(2, $mine['import_count']);
        $this->assertSame([['id' => $copyId, 'version' => 1, 'port_count' => 2, 'updated_at' => '2026-01-01T00:00:00Z']], $mine['copies']);
        $this->assertSame([], $mine['my_copy_ids']);

        // 写しの持ち主には、取り込み元の版番号
        $copy = $this->call('GET', "/definitions/$copyId", null, $this->b['cookies'])->body['definition'];
        $this->assertSame(['id' => $orig['id'], 'version' => 1, 'latest_version' => 1, 'has_update' => false, 'generic' => false], $copy['source']);
        $this->assertSame([], $copy['copies']);

        // 元が直されると、has_update
        $this->call('PUT', '/definitions/' . $orig['id'], ['name' => '直した'] + $this->bodyOf($orig), $this->a['cookies']);
        $this->publishForTest($orig['id']);   // 中身を変えると確認待ちに戻るので、もう一度公開中にする
        $copy = $this->call('GET', "/definitions/$copyId", null, $this->b['cookies'])->body['definition'];
        $this->assertSame(['id' => $orig['id'], 'version' => 1, 'latest_version' => 2, 'has_update' => true, 'generic' => false], $copy['source']);
        $list = $this->call('GET', '/definitions', null, $this->b['cookies'])->body['definitions'];
        $this->assertSame(true, array_column($list, 'source', 'id')[$copyId]['has_update']);

        // 元を、写しの持ち主から見ると、my_copy_ids。source と copies は見せない
        $seen = $this->call('GET', '/definitions/' . $orig['id'], null, $this->b['cookies'])->body['definition'];
        $this->assertEqualsCanonicalizing([$copyId, $hiddenCopyId], $seen['my_copy_ids']);
        $this->assertNull($seen['source']);
        $this->assertSame([], $seen['copies']);

        // 写しを、元の持ち主から見ると、系統を見せない
        $this->publishForTest($copyId);   // ほかの人の定義を見られるのは、公開中のとき
        $other = $this->call('GET', "/definitions/$copyId", null, $this->a['cookies'])->body['definition'];
        $this->assertNull($other['source']);
        $this->assertSame([], $other['my_copy_ids']);
        $this->assertSame([], $other['copies']);

        // 覚えている版番号だけを進める（内容は同じなので、版番号は増えない）
        $updated = $defs->replace($copyId, 1, DefinitionInput::parse($this->bodyOf($copy)), 2);
        $this->assertSame(1, $updated['version']);
        $this->assertSame(2, $updated['source_version']);

        // 元が消えると、source は null
        $this->call('DELETE', '/definitions/' . $orig['id'], null, $this->a['cookies']);
        $copy = $this->call('GET', "/definitions/$copyId", null, $this->b['cookies'])->body['definition'];
        $this->assertNull($copy['source']);
    }

    public function testReplaceThrowsVersionConflict(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->expectException(VersionConflict::class);
        $this->definitions()->replace($d['id'], 2, DefinitionInput::parse($this->bodyOf($d)));
    }

    public function testCreateRollsBackOnError(): void
    {
        $orig = $this->create($this->a['cookies']);
        $input = DefinitionInput::parse($this->sample());
        $input['ports'][1]['shape'] = str_repeat('x', 40);   // 列に入らない値で、途中で失敗させる
        try {
            $this->definitions()->create($this->b['id'], $input, $orig['id'], 1);
            $this->fail('例外が出ませんでした');
        } catch (\PDOException) {
        }
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(2, $this->rows('definition_ports'));
        $this->assertSame(0, $this->definitions()->find($orig['id'])['import_count']);
    }

    public function testReplaceRollsBackOnError(): void
    {
        $d = $this->create($this->a['cookies']);
        $input = DefinitionInput::parse(['name' => '変えた', 'ports' => [...$d['ports'], ['label' => '足す', 'shape' => 'usb-c', 'gender' => 'male']]] + $this->bodyOf($d));
        $input['ports'][2]['shape'] = str_repeat('x', 40);
        try {
            $this->definitions()->replace($d['id'], 1, $input);
            $this->fail('例外が出ませんでした');
        } catch (\PDOException) {
        }
        $this->assertSame($d, $this->call('GET', '/definitions/' . $d['id'], null, $this->a['cookies'])->body['definition']);
    }
}
