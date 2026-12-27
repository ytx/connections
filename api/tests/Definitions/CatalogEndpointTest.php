<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\GenericCatalog;
use App\Http\Response;

final class CatalogEndpointTest extends ApiCase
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

    /**
     * 登録して、公開中にする（探すに出るのは、公開中の定義だけ）
     *
     * @param array<string,string> $cookies @param array<string,mixed> $over @return array<string,mixed>
     */
    private function published(array $cookies, array $over = []): array
    {
        $d = $this->create($cookies, $over);
        $this->publishForTest($d['id']);
        return $d;
    }

    /** @param array<string,mixed> $query */
    private function search(array $query = []): Response
    {
        return $this->call('GET', '/catalog', null, $this->a['cookies'], $query);
    }

    /** @param array<string,mixed> $query @return list<string> */
    private function names(array $query): array
    {
        $res = $this->search($query);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $names = array_column($res->body['definitions'], 'name');
        sort($names);
        return $names;
    }

    public function testFindsOthersAndMine(): void
    {
        $mine = $this->published($this->a['cookies'], ['name' => '自分の']);
        $theirs = $this->published($this->b['cookies'], ['name' => 'ほかの人の']);
        $res = $this->search();
        $this->assertSame(200, $res->status);
        $this->assertSame(['definitions', 'page', 'has_more'], array_keys($res->body));
        $this->assertSame(1, $res->body['page']);
        $this->assertFalse($res->body['has_more']);
        $byId = array_column($res->body['definitions'], null, 'id');
        $this->assertCount(2, $byId);
        $this->assertTrue($byId[$mine['id']]['mine']);
        $this->assertFalse($byId[$theirs['id']]['mine']);
        $this->assertSame(2, $byId[$theirs['id']]['port_count']);
        $this->assertSame([
            'id', 'kind', 'maker', 'model', 'name', 'port_count', 'version', 'updated_at', 'import_count', 'mine', 'generic', 'hidden', 'source', 'my_copy_ids',
        ], array_keys($byId[$theirs['id']]));
        $this->assertFalse($byId[$theirs['id']]['generic']);
        $this->assertFalse($byId[$mine['id']]['generic']);
    }

    public function testAllWordsMustMatch(): void
    {
        $this->published($this->b['cookies'], ['maker' => 'Anker', 'model' => 'PowerExpand', 'name' => 'ハブ']);
        $this->published($this->b['cookies'], ['maker' => 'Anker', 'model' => 'Nano', 'name' => '充電器']);
        $this->published($this->b['cookies'], ['maker' => 'Belkin', 'model' => 'Nano', 'name' => '充電器 B']);
        $this->assertSame(['充電器'], $this->names(['q' => 'anker nano']));
        $this->assertSame(['充電器'], $this->names(['q' => "  ANKER\u{3000}nano  "]));
        $this->assertSame(['ハブ', '充電器'], $this->names(['q' => 'anker']));
        $this->assertSame(['充電器', '充電器 B'], $this->names(['q' => '充電']));
        $this->assertSame(['ハブ', '充電器', '充電器 B'], $this->names(['q' => ' ']));
        // 6 語目からは使わない
        $this->assertSame(['充電器'], $this->names(['q' => 'anker nano a n 充 存在しない語']));
    }

    public function testWildcardsAreLiteral(): void
    {
        $this->published($this->b['cookies'], ['name' => '充電 100%']);
        $this->published($this->b['cookies'], ['name' => 'snake_case']);
        $this->published($this->b['cookies'], ['name' => 'back\\slash']);
        $this->published($this->b['cookies'], ['name' => 'ふつう']);
        $this->assertSame(['充電 100%'], $this->names(['q' => '%']));
        $this->assertSame(['snake_case'], $this->names(['q' => '_']));
        $this->assertSame(['back\\slash'], $this->names(['q' => '\\']));
        $this->assertSame(['充電 100%'], $this->names(['q' => '0%']));
        $this->assertSame([], $this->names(['q' => '!']));
    }

    public function testCatalogFindsEmoji(): void
    {
        $this->published($this->b['cookies'], ['name' => '電源タップ 🔌']);
        $this->published($this->b['cookies'], ['name' => 'ゲーム機 🎮']);
        $this->published($this->b['cookies'], ['name' => '絵文字なし']);
        // 4 バイトの文字も、ほかの絵文字と取り違えずに探せる
        $this->assertSame(['電源タップ 🔌'], $this->names(['q' => '🔌']));
        $this->assertSame(['ゲーム機 🎮'], $this->names(['q' => '🎮']));
        $this->assertSame(['電源タップ 🔌'], $this->names(['q' => 'タップ 🔌']));
    }

    public function testKindFilter(): void
    {
        $this->published($this->b['cookies'], ['kind' => 'device', 'name' => '機器']);
        $this->published($this->b['cookies'], ['kind' => 'cable', 'name' => 'ケーブル']);
        $this->published($this->b['cookies'], ['kind' => 'adapter', 'name' => '変換']);
        $this->assertSame(['ケーブル'], $this->names(['kind' => 'cable']));
        $this->assertSame(['変換'], $this->names(['kind' => 'adapter']));
        $this->assertCount(3, $this->names(['kind' => '']));
    }

    public function testHiddenIsExcluded(): void
    {
        $mine = $this->published($this->a['cookies'], ['name' => '自分の隠された']);
        $theirs = $this->published($this->b['cookies'], ['name' => 'ほかの人の隠された']);
        $this->published($this->b['cookies'], ['name' => '見える']);
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id IN (?, ?)')->execute(['2026-01-01 00:00:00', $mine['id'], $theirs['id']]);
        $this->assertSame(['見える'], $this->names([]));
    }

    public function testOrderAndPaging(): void
    {
        for ($i = 1; $i <= 31; $i++) {
            $this->insertDefinition($this->b['id'], [
                'publish_state' => 'published',
                'name' => sprintf('定義 %02d', $i),
                'import_count' => $i === 5 ? 10 : 0,
                'updated_at' => sprintf('2026-01-01 00:00:%02d', $i % 3 === 0 ? 0 : $i),
            ]);
        }
        $p1 = $this->search();
        $this->assertSame(200, $p1->status);
        $this->assertCount(30, $p1->body['definitions']);
        $this->assertTrue($p1->body['has_more']);
        $this->assertSame(1, $p1->body['page']);
        $names = array_column($p1->body['definitions'], 'name');
        $this->assertSame('定義 05', $names[0]);   // 取り込まれた回数が多いものが先
        $this->assertSame('定義 31', $names[1]);   // 次は新しい順
        $this->assertSame('定義 29', $names[2]);
        // updated_at が同じなら、id の大きい順
        $this->assertSame(['定義 30', '定義 27', '定義 24'], array_slice($names, 21, 3));

        $p2 = $this->search(['page' => '2']);
        $this->assertSame(200, $p2->status);
        $this->assertSame(['定義 03'], array_column($p2->body['definitions'], 'name'));
        $this->assertFalse($p2->body['has_more']);
        $this->assertSame(2, $p2->body['page']);

        $p3 = $this->search(['page' => '3']);
        $this->assertSame([], $p3->body['definitions']);
        $this->assertFalse($p3->body['has_more']);
    }

    public function testLastPageHasNoMore(): void
    {
        // 101 ページ目は 422 なので、100 ページ目の後に続きがあっても has_more は false
        $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, publish_state, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 100)
             SELECT ?, \'device\', \'\', \'\', \'Dock\', \'\', \'published\', \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\'
             FROM seq a CROSS JOIN seq b WHERE b.n <= 31'
        )->execute([$this->b['id']]);
        $p99 = $this->search(['page' => '99']);
        $this->assertTrue($p99->body['has_more']);
        $p100 = $this->search(['page' => '100']);
        $this->assertSame(200, $p100->status);
        $this->assertCount(30, $p100->body['definitions']);
        $this->assertFalse($p100->body['has_more']);
    }

    public function testInvalidQueryIs422(): void
    {
        foreach ([
            [['kind' => 'tv'], 'kind'],
            [['kind' => ['device']], 'kind'],
            [['page' => '0'], 'page'],
            [['page' => 'abc'], 'page'],
            [['page' => '101'], 'page'],
            [['page' => '1.5'], 'page'],
            [['page' => ''], 'page'],
            [['page' => '01'], 'page'],
            [['q' => str_repeat('あ', 101)], 'q'],
            [['q' => ['a']], 'q'],
            [['q' => "\xff"], 'q'],
        ] as [$query, $field]) {
            $res = $this->search($query);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertArrayHasKey($field, $res->body['error']['fields'], json_encode($query) ?: '');
        }
        $this->assertSame(200, $this->search(['q' => str_repeat('あ', 100), 'page' => '100'])->status);
    }

    public function testMyCopyIds(): void
    {
        $theirs = $this->published($this->b['cookies'], ['name' => 'B の']);
        $copy = $this->insertDefinition($this->a['id'], [
            'name' => 'A の写し', 'source_definition_id' => $theirs['id'], 'source_version' => 1, 'publish_state' => 'published',
        ]);
        $byId = array_column($this->search()->body['definitions'], null, 'id');
        $this->assertSame([$copy], $byId[$theirs['id']]['my_copy_ids']);
        $this->assertSame([], $byId[$copy]['my_copy_ids']);
        $this->assertSame(['id' => $theirs['id'], 'version' => 1, 'latest_version' => 1, 'has_update' => false, 'generic' => false], $byId[$copy]['source']);
        // B から見ると、A の写しに系統は無い
        $fromB = array_column($this->call('GET', '/catalog', null, $this->b['cookies'])->body['definitions'], null, 'id');
        $this->assertNull($fromB[$copy]['source']);
        $this->assertSame([], $fromB[$theirs['id']]['my_copy_ids']);
    }

    public function testResponseHidesOwner(): void
    {
        $this->published($this->b['cookies']);
        $json = (string) json_encode($this->search()->body, JSON_UNESCAPED_UNICODE);
        $this->assertStringNotContainsString('owner', $json);
        // 持ち主の番号（public_id）も出ない
        $this->assertStringNotContainsString($this->b['public_id'], $json);
        $this->assertStringNotContainsString('public_id', $json);
    }

    /** @param list<array{key:string, input:array<string,mixed>}>|null $entries */
    private function syncGeneric(?array $entries = null): void
    {
        (new GenericCatalog($this->pdo, $this->definitionsRepo(), $entries === null ? null : fn (): array => $entries))->sync();
    }

    private function genericId(string $key): int
    {
        $st = $this->pdo->prepare('SELECT id FROM definitions WHERE generic_key = ?');
        $st->execute([$key]);
        $id = $st->fetchColumn();
        $this->assertNotFalse($id, $key);
        return (int) $id;
    }

    public function testGenericComeFirstThenTheUsualOrder(): void
    {
        $popular = $this->published($this->b['cookies'], ['name' => 'よく取り込まれる']);
        $this->pdo->exec('UPDATE definitions SET import_count = 999 WHERE id = ' . (int) $popular['id']);
        $this->syncGeneric();
        $total = count(GenericCatalog::entries());

        $seen = [];
        for ($page = 1; ; $page++) {
            $res = $this->search(['page' => (string) $page]);
            $this->assertSame(200, $res->status);
            array_push($seen, ...$res->body['definitions']);
            if (!$res->body['has_more']) {
                break;
            }
        }
        $this->assertCount($total + 1, $seen);
        foreach (array_slice($seen, 0, $total) as $d) {
            $this->assertTrue($d['generic'], $d['name']);
            $this->assertFalse($d['mine']);
            $this->assertFalse($d['hidden']);
        }
        $last = $seen[$total];
        $this->assertSame($popular['id'], $last['id']);
        $this->assertFalse($last['generic']);
    }

    public function testGenericResponsesDoNotRevealTheOwner(): void
    {
        $this->syncGeneric();
        $bodies = [];
        for ($page = 1; $page <= 2; $page++) {
            $bodies[] = $this->search(['page' => (string) $page])->body;
        }
        $id = $this->genericId('cable-hdmi');
        $detail = $this->call('GET', "/definitions/$id", null, $this->a['cookies']);
        $this->assertSame(200, $detail->status);
        $bodies[] = $detail->body;
        $ownerPublicId = (string) $this->pdo->query("SELECT public_id FROM users WHERE system_key = 'generic'")->fetchColumn();
        $this->assertNotSame('', $ownerPublicId);
        foreach ($bodies as $body) {
            $json = (string) json_encode($body, JSON_UNESCAPED_UNICODE);
            // 持ち主の id の欄（owner_id）も、持ち主の番号（public_id）も出ない
            $this->assertStringNotContainsString('owner', $json);
            $this->assertStringNotContainsString('public_id', $json);
            $this->assertStringNotContainsString($ownerPublicId, $json);
        }
        $d = $detail->body['definition'];
        $this->assertTrue($d['generic']);
        $this->assertFalse($d['mine']);
        // 持ち主でないので、写しの一覧も実物の数も出ない
        $this->assertSame([], $d['copies']);
        $this->assertNull($d['item_count']);
        $this->assertSame('HDMI ケーブル', $d['name']);
        $this->assertSame('', $d['maker']);
        $this->assertSame('', $d['model']);
    }

    public function testGenericCanBeFilteredByKindAndWords(): void
    {
        $this->published($this->b['cookies'], ['kind' => 'device', 'name' => 'HDMI 切替器']);
        $this->syncGeneric();
        $res = $this->search(['kind' => 'cable', 'q' => 'HDMI']);
        $this->assertSame(200, $res->status);
        $names = array_column($res->body['definitions'], 'name');
        sort($names);
        $this->assertSame(['HDMI ケーブル', 'USB-C – HDMI ケーブル'], $names);
        foreach ($res->body['definitions'] as $d) {
            $this->assertTrue($d['generic']);
            $this->assertSame('cable', $d['kind']);
        }
    }

    public function testGenericCanBeCopiedAndTheCopySeesUpdates(): void
    {
        $entries = GenericCatalog::entries();
        $this->syncGeneric($entries);
        $id = $this->genericId('cable-hdmi');
        $res = $this->call('POST', "/definitions/$id/copy", null, $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copy = $res->body['definition'];
        $this->assertTrue($copy['mine']);
        $this->assertFalse($copy['generic']);
        $this->assertSame(['id' => $id, 'version' => 1, 'latest_version' => 1, 'has_update' => false, 'generic' => true], $copy['source']);
        // 自分の定義の一覧（Summary）でも、取り込み元が汎用の定義だと分かる
        $listed = array_column($this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'], 'source', 'id');
        $this->assertTrue($listed[$copy['id']]['generic']);
        $st =$this->pdo->prepare('SELECT generic_key FROM definitions WHERE id = ?');
        $st->execute([$copy['id']]);
        $this->assertNull($st->fetchColumn());
        // 取り込まれた回数は、これまでどおり数える。写しを持っていることも分かる
        $byId = array_column($this->search(['kind' => 'cable', 'q' => 'HDMI'])->body['definitions'], null, 'id');
        $this->assertSame(1, $byId[$id]['import_count']);
        $this->assertSame([$copy['id']], $byId[$id]['my_copy_ids']);

        // 一覧を変えて合わせると、写しに更新が出る
        foreach ($entries as &$e) {
            if ($e['key'] === 'cable-hdmi') {
                $e['input']['memo'] = '直した';
            }
        }
        unset($e);
        $this->syncGeneric($entries);
        $mine = $this->call('GET', '/definitions/' . $copy['id'], null, $this->a['cookies'])->body['definition'];
        $this->assertSame(['id' => $id, 'version' => 1, 'latest_version' => 2, 'has_update' => true, 'generic' => true], $mine['source']);
        // 汎用の定義の側では、写しを見せない（持ち主でないため）
        $this->assertSame([], $this->call('GET', "/definitions/$id", null, $this->a['cookies'])->body['definition']['copies']);
    }

    public function testGenericCannotBeChangedOrDeletedOrPlaced(): void
    {
        $this->syncGeneric();
        $id = $this->genericId('cable-hdmi');
        $before = $this->pdo->query("SELECT version, updated_at FROM definitions WHERE id = $id")->fetch(\PDO::FETCH_ASSOC);
        $body = $this->sample(['version' => 1]);
        $this->assertError($this->call('PUT', "/definitions/$id", $body, $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/definitions/$id", null, $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->pdo->query("SELECT version, updated_at FROM definitions WHERE id = $id")->fetch(\PDO::FETCH_ASSOC));

        // 自分の定義でないので、実物は置けない（無い id と同じ 422）
        $place = $this->call('POST', '/places', ['name' => '自宅'], $this->a['cookies'])->body['place'];
        $diagram = (int) $this->pdo->query('SELECT MIN(id) FROM diagrams WHERE place_id = ' . (int) $place['id'])->fetchColumn();
        $res = $this->call('POST', "/places/{$place['id']}/items", [
            'definition_id' => $id, 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null, 'diagram_id' => $diagram,
        ], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertArrayHasKey('definition_id', $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('items'));
    }

    public function testWithdrawingUserKeepsGenericDefinitions(): void
    {
        $this->syncGeneric();
        $id = $this->genericId('cable-hdmi');
        $this->assertSame(201, $this->call('POST', "/definitions/$id/copy", null, $this->a['cookies'])->status);
        $generic = (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn();
        $this->assertSame(200, $this->call('DELETE', '/account', null, $this->a['cookies'])->status);
        $this->assertSame($generic, (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn());
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
        // 退会した人の写しは消える
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE owner_id = ' . $this->a['id'])->fetchColumn());
    }
}
