<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\KindInUse;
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
        $this->a = $this->loginAs('a');
        $this->b = $this->loginAs('b');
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

    /**
     * B がテレビの写しを作り、HDMI 1 と LAN を消す。A が、その写しから取り込む
     * （写すのも、取り込むのも、相手の定義が公開中であること。どちらも公開中にしておく）
     *
     * @return array{id:int, version:int, keys:list<string>}
     */
    private function othersCopyWithoutHdmi1AndLan(): array
    {
        $keys = array_column($this->detail()['ports'], 'port_key');
        $this->publishForTest($this->tv['id']);
        $res = $this->call('POST', "/definitions/{$this->tv['id']}/copy", null, $this->b['cookies']);
        $this->assertSame(201, $res->status);
        $copy = $res->body['definition'];
        $body = array_intersect_key($copy, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = [$copy['ports'][1]];
        $res = $this->call('PUT', "/definitions/{$copy['id']}", $body, $this->b['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->publishForTest($copy['id']);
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
        // ほかの人から見ると null（キーはある）。ほかの人が見られるのは、公開中の定義
        $this->publishForTest($this->tv['id']);
        $theirs = $this->detail($this->b['cookies']);
        $this->assertArrayHasKey('item_count', $theirs);
        $this->assertNull($theirs['item_count']);
        // 一覧（Summary）には出さない
        $list = $this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'];
        $this->assertArrayNotHasKey('item_count', $list[0]);
    }

    public function testDeleteAccountRemovesEverything(): void
    {
        $this->publishForTest($this->tv['id']);
        $res = $this->call('POST', "/definitions/{$this->tv['id']}/copy", null, $this->b['cookies']);
        $this->assertSame(201, $res->status);
        $copyId = $res->body['definition']['id'];
        $this->place($this->b['cookies'], 'B の部屋');

        $res = $this->call('DELETE', '/account', null, $this->a['cookies']);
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
        // ほかの人の写しと場所（ログインのときにできた「自宅」と、作った場所）は残る（取り込み元は無くなる）
        $this->assertSame(['自宅', 'B の部屋'], $this->pdo->query('SELECT name FROM places ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN));
        $this->assertSame(2, $this->rows('places'));
        $copy = $this->call('GET', "/definitions/$copyId", null, $this->b['cookies']);
        $this->assertSame(200, $copy->status);
        $this->assertNull($copy->body['definition']['source']);
        $this->assertSame(3, count($copy->body['definition']['ports']));
    }

    /** 定義の種類を変える PUT（ほかは、読んだ内容のまま） */
    private function putKind(int $definitionId, string $kind): \App\Http\Response
    {
        $res = $this->call('GET', "/definitions/$definitionId", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $d = $res->body['definition'];
        $body = array_intersect_key($d, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = $d['ports'];
        $body['kind'] = $kind;
        return $this->call('PUT', "/definitions/$definitionId", $body, $this->a['cookies']);
    }

    public function testKindBetweenDeviceAndAdapterCanChangeWithItems(): void
    {
        $res = $this->putKind($this->tv['id'], 'adapter');
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('adapter', $res->body['definition']['kind']);
        $this->assertSame(2, $res->body['definition']['version']);
        $res = $this->putKind($this->tv['id'], 'device');
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('device', $res->body['definition']['kind']);
    }

    public function testKindToCableIsRefusedWithItems(): void
    {
        $before = $this->snapshot();
        $this->clock->advance(60);
        $res = $this->putKind($this->tv['id'], 'cable');
        $this->assertError($res, 409, 'KIND_IN_USE');
        $this->assertSame('この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません', $res->body['error']['message']);
        // 定義の行もポートも（版番号も）変わらない
        $this->assertSame($before, $this->snapshot());
        $this->assertSame(1, $this->detail()['version']);
        $this->assertSame('device', $this->detail()['kind']);
    }

    public function testKindFromCableIsRefusedWithItems(): void
    {
        $cable = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'ケーブル');
        $this->item($this->a['cookies'], $this->place['id'], $cable['id']);
        $before = $this->snapshot();
        foreach (['device', 'adapter'] as $kind) {
            $res = $this->putKind($cable['id'], $kind);
            $this->assertError($res, 409, 'KIND_IN_USE');
        }
        $this->assertSame($before, $this->snapshot());
    }

    public function testKindCanChangeFreelyWithoutItems(): void
    {
        $def = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], '未使用');
        foreach (['cable', 'adapter', 'cable', 'device', 'adapter'] as $i => $kind) {
            $res = $this->putKind($def['id'], $kind);
            $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
            $this->assertSame($kind, $res->body['definition']['kind']);
            $this->assertSame($i + 2, $res->body['definition']['version']);
        }
        // 実物を消せば、ケーブルに変えられる
        $this->assertSame(200, $this->call('DELETE', "/items/{$this->t['id']}", null, $this->a['cookies'])->status);
        $res = $this->putKind($this->tv['id'], 'cable');
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('cable', $res->body['definition']['kind']);
    }

    public function testMergeChangingKindToCableIsRefusedWithItems(): void
    {
        $theirs = $this->create($this->b['cookies'], ['kind' => 'cable', 'name' => 'ケーブル', 'ports' => []]);
        $theirAdapter = $this->create($this->b['cookies'], ['kind' => 'adapter', 'name' => 'アダプタ', 'ports' => []]);
        $this->publishForTest($theirs['id']);
        $this->publishForTest($theirAdapter['id']);
        $before = $this->snapshot();
        $this->clock->advance(60);
        $merge = fn (array $other, int $version): \App\Http\Response => $this->call('POST', "/definitions/{$this->tv['id']}/merge", [
            'version' => $version, 'other_id' => $other['id'], 'other_version' => $other['version'],
            'fields' => ['kind'], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => [],
        ], $this->a['cookies']);

        $res = $merge($theirs, 1);
        $this->assertError($res, 409, 'KIND_IN_USE');
        $this->assertSame('この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません', $res->body['error']['message']);
        $this->assertSame($before, $this->snapshot());

        // 機器からアダプタへは、取り込める
        $res = $merge($theirAdapter, 1);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('adapter', $res->body['definition']['kind']);
    }

    /** 名前の無いポートは、名前を作らずに「名前のないポート N 個」とまとめる */
    public function testPortInUseMessageCountsUnnamedPorts(): void
    {
        $c = $this->a['cookies'];
        $def = $this->create($c, ['kind' => 'device', 'name' => '切替器', 'ports' => [
            ['label' => '', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => 'HDMI 1', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => '', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
            ['label' => '', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
        ]]);
        $ports = $this->portRowIds($def['id']);
        $box = $this->item($c, $this->place['id'], $def['id']);
        // 4 つ目は使わない
        foreach ([0, 1, 2] as $i) {
            $stick = $this->item($c, $this->place['id'], $this->stickDef);
            $this->assertSame(201, $this->connect($c, $this->place['id'], [$box['id'], $ports[$i]], [$stick['id'], $this->stickPort])->status);
        }
        $put = function (array $keep, array $over = []) use ($def, $c): \App\Http\Response {
            $d = $this->call('GET', "/definitions/{$def['id']}", null, $c)->body['definition'];
            $body = array_intersect_key($d, array_flip([...DefinitionInput::FIELDS, 'version']));
            $body['ports'] = [];
            foreach ($keep as $i) {
                $body['ports'][] = array_replace($d['ports'][$i], $over[$i] ?? []);
            }
            return $this->call('PUT', "/definitions/{$def['id']}", $body, $c);
        };

        $res = $put([3]);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（HDMI 1、名前のないポート 2 個）', $res->body['error']['message']);

        $res = $put([1, 3]);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（名前のないポート 2 個）', $res->body['error']['message']);

        $res = $put([0, 1, 3]);
        $this->assertError($res, 409, 'PORT_IN_USE');
        $this->assertSame('結線で使っているポートは消せません（名前のないポート 1 個）', $res->body['error']['message']);

        // 名前を消す（ポートは残す）ことは、使っていてもできる
        $res = $put([0, 1, 2, 3], [1 => ['label' => '']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['', '', '', ''], array_column($res->body['definition']['ports'], 'label'));
    }

    /**
     * 種類を変えるときの順は、定義の行の FOR UPDATE → ポートの行の FOR UPDATE → 実物の数の読み。
     * 場所の行には触れない
     */
    public function testReplaceChangingKindLocksBeforeCountingItems(): void
    {
        $d = $this->detail();
        $body = array_intersect_key($d, array_flip(DefinitionInput::FIELDS));
        $body['ports'] = $d['ports'];
        $body['kind'] = 'cable';
        $input = DefinitionInput::parse($body);
        $before = $this->snapshot();
        $second = RecordingPdo::open();
        $defs = self::recordingDefinitions($second, $this->clock->closure());

        $second->sqls = [];
        try {
            $defs->replace($this->tv['id'], 1, $input);
            $this->fail('KindInUse が投げられない');
        } catch (KindInUse) {
        }
        $inTransaction = self::afterBegin($second);
        $this->assertCount(3, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/\ASELECT \* FROM definitions WHERE id = \? FOR UPDATE\z/', $inTransaction[0]);
        $this->assertMatchesRegularExpression('/FROM definition_ports WHERE definition_id = \? .*FOR UPDATE\z/', $inTransaction[1]);
        $this->assertMatchesRegularExpression('/\ASELECT COUNT\(\*\) FROM items WHERE definition_id = \?\z/', $inTransaction[2]);
        foreach ($second->sqls as $sql) {
            $this->assertStringNotContainsString('places', $sql);
        }
        $this->assertSame($before, $this->snapshot());
        $this->assertFalse($second->inTransaction());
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
