<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\PortInUse;
use App\Places\Connections;
use App\Places\Items;
use App\Places\Places;

/**
 * 結線で使っているポートと、実物がある定義を、消せないこと（409）。
 * 退会は、これまでどおり、すべてを消せること。
 */
final class InUseTest extends PlaceCase
{
    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;
    /** @var array{id:int, ports:list<int>} テレビ（HDMI 1、HDMI 2、LAN） */
    private array $tv;
    /** @var array<string,mixed> */
    private array $place;
    /** @var array<string,mixed> */
    private array $t;
    /** @var array<string,mixed> */
    private array $s;
    private int $stickDef;
    private int $stickPort;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
        $c = $this->a['cookies'];
        $this->place = $this->place($c);
        $tv = $this->create($c, ['kind' => 'device', 'name' => 'テレビ', 'ports' => [
            ['label' => 'HDMI 1', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => 'HDMI 2', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => 'LAN', 'shape' => 'rj45', 'gender' => 'female', 'standard' => ''],
        ]]);
        $this->tv = ['id' => $tv['id'], 'ports' => $this->portRowIds($tv['id'])];
        $stick = $this->definitionWith($c, 'device', [['hdmi', 'male']], 'スティック');
        $this->stickDef = $stick['id'];
        $this->stickPort = $stick['ports'][0];
        $this->t = $this->item($c, $this->place['id'], $this->tv['id']);
        $this->s = $this->item($c, $this->place['id'], $this->stickDef);
        $res = $this->connect($c, $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$this->s['id'], $this->stickPort]);
        $this->assertSame(201, $res->status);
    }

    /** @return array<string,mixed> 自分のテレビの Detail */
    private function detail(?array $cookies = null): array
    {
        $res = $this->call('GET', "/definitions/{$this->tv['id']}", null, $cookies ?? $this->a['cookies']);
        $this->assertSame(200, $res->status);
        return $res->body['definition'];
    }

    /** @param list<int> $keep 残すポートの並びの番号 @param array<int,array<string,string>> $over ポートの属性の上書き */
    private function put(array $keep, array $over = []): \App\Http\Response
    {
        $d = $this->detail();
        $body = array_intersect_key($d, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = [];
        foreach ($keep as $i) {
            $body['ports'][] = array_replace($d['ports'][$i], $over[$i] ?? []);
        }
        return $this->call('PUT', "/definitions/{$this->tv['id']}", $body, $this->a['cookies']);
    }

    /** 定義とポートと結線の、いまの行のすべて @return list<mixed> */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM definitions ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM definition_ports ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    public function testPutRemovingUsedPortIsRefused(): void
    {
        $before = $this->snapshot();
        $this->clock->advance(60);
        $res = $this->put([1, 2]);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（HDMI 1）', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());
        $this->assertSame(1, $this->detail()['version']);
    }

    /** 使っているポートを消し、同じ名前の新しいポート（port_key なし）を足しても、消したことになる */
    public function testPutReplacingUsedPortWithSameNameIsRefused(): void
    {
        $before = $this->snapshot();
        $this->clock->advance(60);
        $d = $this->detail();
        $body = array_intersect_key($d, array_flip([...DefinitionInput::FIELDS, 'version']));
        $fresh = $d['ports'][0];
        unset($fresh['port_key']);
        $this->assertSame('HDMI 1', $fresh['label']);
        $body['ports'] = [$fresh, $d['ports'][1], $d['ports'][2]];
        $res = $this->call('PUT', "/definitions/{$this->tv['id']}", $body, $this->a['cookies']);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（HDMI 1）', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());
        $this->assertSame(1, $this->detail()['version']);
    }

    public function testMessageNamesEveryUsedPort(): void
    {
        $s2 = $this->item($this->a['cookies'], $this->place['id'], $this->stickDef);
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$s2['id'], $this->stickPort], [$this->t['id'], $this->tv['ports'][1]])->status);
        $before = $this->snapshot();
        // LAN は使っていないので、名前に入らない。ほかの項目を直していても、何も書き換えない
        $d = $this->detail();
        $res = $this->call('PUT', "/definitions/{$this->tv['id']}", ['name' => '直した', 'ports' => []] + array_intersect_key($d, array_flip([...DefinitionInput::FIELDS, 'version'])), $this->a['cookies']);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（HDMI 1、HDMI 2）', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());
    }

    public function testPutRemovingUnusedPort(): void
    {
        $res = $this->put([0, 1]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['HDMI 1', 'HDMI 2'], array_column($res->body['definition']['ports'], 'label'));
        $this->assertSame(2, $res->body['definition']['version']);
        $this->assertSame(array_slice($this->tv['ports'], 0, 2), $this->portRowIds($this->tv['id']));
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testRenamingUsedPortKeepsConnection(): void
    {
        $res = $this->put([0, 1, 2], [0 => ['label' => '入力 1']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('入力 1', $res->body['definition']['ports'][0]['label']);
        $this->assertSame($this->tv['ports'], $this->portRowIds($this->tv['id']));
        $graph = $this->graph($this->a['cookies'], $this->place['id']);
        $this->assertCount(1, $graph['connections']);
        $this->assertSame(['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]], $graph['connections'][0]['a']);
    }

    /** B がテレビの写しを作り、HDMI 1 と LAN を消す。A が、その写しから取り込む @return array{id:int, version:int, keys:list<string>} */
    private function othersCopyWithoutHdmi1AndLan(): array
    {
        $keys = array_column($this->detail()['ports'], 'port_key');
        $res = $this->call('POST', "/definitions/{$this->tv['id']}/copy", null, $this->b['cookies']);
        $this->assertSame(201, $res->status);
        $copy = $res->body['definition'];
        $body = array_intersect_key($copy, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = [$copy['ports'][1]];
        $res = $this->call('PUT', "/definitions/{$copy['id']}", $body, $this->b['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return ['id' => $copy['id'], 'version' => $res->body['definition']['version'], 'keys' => $keys];
    }

    public function testDiffShowsInUse(): void
    {
        $other = $this->othersCopyWithoutHdmi1AndLan();
        $res = $this->call('GET', "/definitions/{$this->tv['id']}/diff", null, $this->a['cookies'], ['other' => (string) $other['id']]);
        $this->assertSame(200, $res->status);
        $missing = $res->body['diff']['ports']['missing'];
        $this->assertSame([$other['keys'][0], $other['keys'][2]], array_map(static fn (array $m): string => $m['port']['port_key'], $missing));
        $this->assertSame([true, false], array_column($missing, 'in_use'));
        // 行の id は出さない
        $this->assertArrayNotHasKey('id', $missing[0]['port']);
    }

    public function testMergeRemovingUsedPortIsRefused(): void
    {
        $other = $this->othersCopyWithoutHdmi1AndLan();
        $before = $this->snapshot();
        $this->clock->advance(60);
        $merge = fn (array $remove): \App\Http\Response => $this->call('POST', "/definitions/{$this->tv['id']}/merge", [
            'version' => 1, 'other_id' => $other['id'], 'other_version' => $other['version'],
            'fields' => [], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => $remove,
        ], $this->a['cookies']);

        $res = $merge([$other['keys'][0], $other['keys'][2]]);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（HDMI 1）', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());

        // 使っていないポートだけなら、取り込める
        $res = $merge([$other['keys'][2]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['HDMI 1', 'HDMI 2'], array_column($res->body['definition']['ports'], 'label'));
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testDeleteDefinitionWithItemsIsRefused(): void
    {
        $before = $this->snapshot();
        $res = $this->call('DELETE', "/definitions/{$this->tv['id']}", null, $this->a['cookies']);
        $this->assertError($res, 409, 'DEFINITION_IN_USE');
        $this->assertSame('この定義の実物があるので、消せません', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());

        $this->assertSame(200, $this->call('DELETE', "/items/{$this->t['id']}", null, $this->a['cookies'])->status);
        $res = $this->call('DELETE', "/definitions/{$this->tv['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $this->assertError($this->call('GET', "/definitions/{$this->tv['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
        // ほかの定義（スティック）は、実物があるので消せないまま
        $this->assertError($this->call('DELETE', "/definitions/{$this->stickDef}", null, $this->a['cookies']), 409, 'DEFINITION_IN_USE');
    }

    public function testItemCountIsOnlyForOwner(): void
    {
        $other = $this->place($this->a['cookies'], '実家');
        $this->item($this->a['cookies'], $other['id'], $this->tv['id']);
        $this->assertSame(2, $this->detail()['item_count']);
        $unused = $this->create($this->a['cookies'], ['name' => '未使用']);
        $this->assertSame(0, $unused['item_count']);
        // ほかの人から見ると null（キーはある）
        $theirs = $this->detail($this->b['cookies']);
        $this->assertArrayHasKey('item_count', $theirs);
        $this->assertNull($theirs['item_count']);
        // 一覧（Summary）には出さない
        $list = $this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'];
        $this->assertArrayNotHasKey('item_count', $list[0]);
    }

    public function testDeleteAccountRemovesEverything(): void
    {
        $res = $this->call('POST', "/definitions/{$this->tv['id']}/copy", null, $this->b['cookies']);
        $this->assertSame(201, $res->status);
        $copyId = $res->body['definition']['id'];
        $this->place($this->b['cookies'], 'B の部屋');

        $res = $this->call('DELETE', '/me', null, $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $count = function (string $sql): int {
            $st = $this->pdo->prepare($sql);
            $st->execute([$this->a['id']]);
            return (int) $st->fetchColumn();
        };
        $this->assertSame(0, $count('SELECT COUNT(*) FROM users WHERE id = ?'));
        $this->assertSame(0, $count('SELECT COUNT(*) FROM places WHERE owner_id = ?'));
        $this->assertSame(0, $count('SELECT COUNT(*) FROM definitions WHERE owner_id = ?'));
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
        // ほかの人の写しと場所は残る（取り込み元は無くなる）
        $this->assertSame(1, $this->rows('places'));
        $copy = $this->call('GET', "/definitions/$copyId", null, $this->b['cookies']);
        $this->assertSame(200, $copy->status);
        $this->assertNull($copy->body['definition']['source']);
        $this->assertSame(3, count($copy->body['definition']['ports']));
    }

    /** 2 本目の接続の Definitions（送った文を覚える） */
    private static function recordingDefinitions(RecordingPdo $pdo, \Closure $clock): Definitions
    {
        $places = new Places($pdo, $clock);
        $items = new Items($pdo, $clock, $places);
        return new Definitions($pdo, $clock, new Connections($pdo, $clock, $places, $items), $items);
    }

    /** @return array<string,mixed> いまのテレビの内容から、HDMI 1 を除いた入力 */
    private function inputWithoutHdmi1(): array
    {
        $d = $this->detail();
        $body = array_intersect_key($d, array_flip(DefinitionInput::FIELDS));
        $body['ports'] = array_slice($d['ports'], 1);
        return DefinitionInput::parse($body);
    }

    /**
     * 使っているかの読みは、定義の行の FOR UPDATE と、ポートの行の FOR UPDATE の後。
     * 1 本目の接続が、結線を作る処理と同じく、ポートの行を FOR SHARE で押さえたまま、2 本目で保存する。
     * 2 本目は、ポートの行の FOR UPDATE で待って時間切れになり、その前に送った文は、定義の行の FOR UPDATE だけ
     */
    public function testReplaceLocksDefinitionAndPortsBeforeReadingUse(): void
    {
        $input = $this->inputWithoutHdmi1();
        $before = $this->snapshot();
        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $defs = self::recordingDefinitions($second, $this->clock->closure());

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM definition_ports WHERE id = ? FOR SHARE')->execute([$this->tv['ports'][2]]);
        $second->sqls = [];
        try {
            $defs->replace($this->tv['id'], 1, $input);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $this->pdo->rollBack();

        $inTransaction = self::afterBegin($second);
        $this->assertCount(2, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/\ASELECT \* FROM definitions WHERE id = \? FOR UPDATE\z/', $inTransaction[0]);
        $this->assertMatchesRegularExpression('/FROM definition_ports WHERE definition_id = \? .*FOR UPDATE\z/', $inTransaction[1]);
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());

        // ロックが取れれば、次に使っているかを読み、409 になる（書き換えの文は送らない）
        $second->sqls = [];
        try {
            $defs->replace($this->tv['id'], 1, $input);
            $this->fail('PortInUse が投げられない');
        } catch (PortInUse $e) {
            $this->assertSame(['HDMI 1'], $e->labels);
        }
        $inTransaction = self::afterBegin($second);
        $this->assertCount(3, $inTransaction, implode("\n", $inTransaction));
        $this->assertStringContainsString('FROM connections', $inTransaction[2]);
        $this->assertSame($before, $this->snapshot());
    }

    /**
     * 実物があるかの読みは、定義の行の FOR UPDATE の後。
     * 1 本目の接続が、実物を作る処理と同じく、定義の行を FOR SHARE で押さえたまま、2 本目で消す
     */
    public function testDeleteLocksDefinitionBeforeReadingItems(): void
    {
        $before = $this->snapshot();
        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $defs = self::recordingDefinitions($second, $this->clock->closure());

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM definitions WHERE id = ? FOR SHARE')->execute([$this->tv['id']]);
        $second->sqls = [];
        try {
            $defs->delete($this->tv['id']);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $this->pdo->rollBack();

        $inTransaction = self::afterBegin($second);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/\ASELECT id FROM definitions WHERE id = \? FOR UPDATE\z/', $inTransaction[0]);
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
    }

    /** @return list<string> トランザクションを始めた後に送った文 */
    private static function afterBegin(RecordingPdo $pdo): array
    {
        $begin = array_search('BEGIN', $pdo->sqls, true);
        self::assertIsInt($begin, implode("\n", $pdo->sqls));
        return array_slice($pdo->sqls, $begin + 1);
    }
}
