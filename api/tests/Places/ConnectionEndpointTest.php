<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\Request;
use App\Places\Connections;
use App\Places\Items;
use App\Places\Places;
use Tests\TestHost;

/** 結線の API（直接つなぐ、外す）と、graph の結線 */
final class ConnectionEndpointTest extends PlaceCase
{
    private const END_MESSAGE = 'この場所の実物のポートを選んでください';

    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
    }

    public function testDirectConnection(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->item($this->a['cookies'], $place['id'], $stick['id']);

        $res = $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $stick['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $id = (int) $this->pdo->query('SELECT id FROM connections')->fetchColumn();
        $expected = [
            'id' => $id,
            'a' => ['item_id' => $t['id'], 'port_id' => $tv['ports'][0]],
            'b' => ['item_id' => $s['id'], 'port_id' => $stick['ports'][0]],
            'warning' => null,
        ];
        $this->assertSame(['connections' => [$expected], 'item' => null, 'definition' => null], $res->body);
        $this->assertSame([$expected], $this->graph($this->a['cookies'], $place['id'])['connections']);
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testMismatchStillConnectsWithWarning(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female'], ['hdmi', 'female']], 'テレビ');
        $pc = $this->definitionWith($this->a['cookies'], 'device', [['usb-c', 'male']], 'PC');
        $t1 = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $t2 = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $p = $this->item($this->a['cookies'], $place['id'], $pc['id']);

        $res = $this->connect($this->a['cookies'], $place['id'], [$t1['id'], $tv['ports'][0]], [$t2['id'], $tv['ports'][0]]);
        $this->assertSame(201, $res->status);
        $this->assertSame('gender', $res->body['connections'][0]['warning']);
        $res = $this->connect($this->a['cookies'], $place['id'], [$t1['id'], $tv['ports'][1]], [$p['id'], $pc['ports'][0]]);
        $this->assertSame(201, $res->status);
        $this->assertSame('shape', $res->body['connections'][0]['warning']);
        $this->assertSame(['gender', 'shape'], array_column($this->graph($this->a['cookies'], $place['id'])['connections'], 'warning'));
    }

    public function testWarningFollowsDefinitionEdits(): void
    {
        // 警告は保存しない。定義を直すと、graph の警告が変わる
        $place = $this->place($this->a['cookies']);
        $tv = $this->create($this->a['cookies'], ['name' => 'テレビ', 'ports' => [['label' => 'HDMI', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '']]]);
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $place['id'], [$t['id'], $this->portRowIds($tv['id'])[0]], [$s['id'], $stick['ports'][0]])->status);
        $this->assertSame('gender', $this->graph($this->a['cookies'], $place['id'])['connections'][0]['warning']);

        $ports = $tv['ports'];
        $ports[0]['gender'] = 'male';
        $res = $this->call('PUT', "/definitions/{$tv['id']}", $this->sample(['name' => 'テレビ', 'version' => 1, 'ports' => $ports]), $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNull($this->graph($this->a['cookies'], $place['id'])['connections'][0]['warning']);
    }

    public function testPortTakenOnEitherSide(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s1 = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        $s2 = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        $tvPort = [$t['id'], $tv['ports'][0]];
        $s1Port = [$s1['id'], $stick['ports'][0]];
        $s2Port = [$s2['id'], $stick['ports'][0]];
        // テレビは a の列に、スティック 1 は b の列に入る
        $this->assertSame(201, $this->connect($this->a['cookies'], $place['id'], $tvPort, $s1Port)->status);

        $cases = [
            'a の列のポートを、a の側に' => [$tvPort, $s2Port],
            'a の列のポートを、b の側に' => [$s2Port, $tvPort],
            'b の列のポートを、a の側に' => [$s1Port, $s2Port],
            'b の列のポートを、b の側に' => [$s2Port, $s1Port],
        ];
        foreach ($cases as $label => [$x, $y]) {
            $res = $this->connect($this->a['cookies'], $place['id'], $x, $y);
            $this->assertError($res, 409, 'PORT_TAKEN');
            $this->assertSame('そのポートには、すでに結線があります。読み込み直してください', $res->body['error']['message'], $label);
            $this->assertSame(1, $this->rows('connections'), $label);
        }
    }

    public function testSamePortOnBothEnds(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $res = $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], [$t['id'], $tv['ports'][0]]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['b' => '両端に同じポートは選べません'], $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testSameItemNeedsCable(): void
    {
        $place = $this->place($this->a['cookies']);
        $sw = $this->definitionWith($this->a['cookies'], 'device', [['rj45', 'female'], ['rj45', 'female']], 'スイッチ');
        $s = $this->item($this->a['cookies'], $place['id'], $sw['id']);
        $res = $this->connect($this->a['cookies'], $place['id'], [$s['id'], $sw['ports'][0]], [$s['id'], $sw['ports'][1]]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['b' => '同じ実物のポートどうしは、ケーブルをはさんでつないでください'], $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testItemsOutsideThePlaceLookTheSame(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $elsewhere = $this->item($this->a['cookies'], $other['id'], $stick['id']);
        $theirsPlace = $this->place($this->b['cookies']);
        $theirsDef = $this->definitionWith($this->b['cookies'], 'device', [['hdmi', 'male']]);
        $theirs = $this->item($this->b['cookies'], $theirsPlace['id'], $theirsDef['id']);

        $bodies = [];
        foreach ([
            '自分の別の場所の実物' => [$elsewhere['id'], $stick['ports'][0]],
            'ほかの人の実物' => [$theirs['id'], $theirsDef['ports'][0]],
            '無い実物' => [999999, $stick['ports'][0]],
        ] as $label => $end) {
            $res = $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], $end);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['b' => self::END_MESSAGE], $res->body['error']['fields'], $label);
            $bodies[] = $res->body;
            // a の側でも同じ
            $res = $this->connect($this->a['cookies'], $place['id'], $end, [$t['id'], $tv['ports'][0]]);
            $this->assertSame(['a' => self::END_MESSAGE], $res->body['error']['fields'], $label);
        }
        // 応答に違いが無い（あるかどうかを教えない）
        $this->assertSame($bodies[0], $bodies[1]);
        $this->assertSame($bodies[0], $bodies[2]);
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testPortOfAnotherDefinition(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        foreach ([$tv['ports'][0], 999999] as $port) {
            $res = $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $port]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['b' => self::END_MESSAGE], $res->body['error']['fields']);
        }
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testMalformedBodies(): void
    {
        $place = $this->place($this->a['cookies']);
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        $a = ['item_id' => $t['id'], 'port_id' => $tv['ports'][0]];
        $b = ['item_id' => $s['id'], 'port_id' => $stick['ports'][0]];
        $viaMessage = 'ポートが 2 個のケーブルを選んでください';
        $cases = [
            [['b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => null, 'b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => [$t['id'], $tv['ports'][0]], 'b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => ['item_id' => (string) $t['id'], 'port_id' => $tv['ports'][0]], 'b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => ['item_id' => 0, 'port_id' => $tv['ports'][0]], 'b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => $a + ['x' => 1], 'b' => $b, 'via' => null], ['a' => self::END_MESSAGE]],
            [['a' => $a, 'b' => ['item_id' => $s['id']], 'via' => null], ['b' => self::END_MESSAGE]],
            [['a' => 'x', 'b' => 5, 'via' => null], ['a' => self::END_MESSAGE, 'b' => self::END_MESSAGE]],
            [['a' => $a, 'b' => $b, 'via' => 5], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => []], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => ['item_id' => '3']], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => ['item_id' => 3, 'definition_id' => 4]], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => ['item_id' => 3, 'x' => 0]], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => ['definition_id' => 4]], ['via' => $viaMessage]],
            [['a' => $a, 'b' => $b, 'via' => ['definition_id' => 4, 'x' => 1.5, 'y' => 0]], ['via' => '位置は -100000 から 100000 の整数で送ってください']],
            [['a' => $a, 'b' => $b, 'via' => ['definition_id' => 4, 'x' => 0, 'y' => 100001]], ['via' => '位置は -100000 から 100000 の整数で送ってください']],
            // 一番上の段の、知らないキー（打ち間違いの "Via" で、ケーブルをはさむつもりが直接つながらないように）
            [['a' => $a, 'b' => $b, 'Via' => ['item_id' => 3]], ['body' => '知らない項目があります']],
            [['a' => $a, 'b' => $b, 'via' => null, 'note' => ''], ['body' => '知らない項目があります']],
            [['b' => $b, 'via' => null, 'x' => 1], ['a' => self::END_MESSAGE, 'body' => '知らない項目があります']],
        ];
        foreach ($cases as $i => [$body, $fields]) {
            $res = $this->call('POST', "/places/{$place['id']}/connections", $body, $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame($fields, $res->body['error']['fields'], "case $i");
        }
        // 5.0 のような小数の書き方も誤り（json_encode は .0 を落とすので、本文を直接書く）
        $raw = sprintf('{"a":{"item_id":%d,"port_id":%d.0},"b":{"item_id":%d,"port_id":%d},"via":null}', $t['id'], $tv['ports'][0], $s['id'], $stick['ports'][0]);
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        $res = $this->kernel->handle(new Request('POST', "/places/{$place['id']}/connections", [], $headers, $raw, $this->a['cookies']));
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['a' => self::END_MESSAGE], $res->body['error']['fields']);

        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame(2, $this->rows('items'));

        // via のキーが無い本文は、via が null と同じ（直接つなぐ）
        $res = $this->call('POST', "/places/{$place['id']}/connections", ['a' => $a, 'b' => $b], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(1, $res->body['connections']);
    }

    public function testOthersPlaceIsNotFound(): void
    {
        $place = $this->place($this->b['cookies']);
        $def = $this->definitionWith($this->b['cookies'], 'device', [['hdmi', 'female'], ['hdmi', 'male']]);
        $x = $this->item($this->b['cookies'], $place['id'], $def['id']);
        $y = $this->item($this->b['cookies'], $place['id'], $def['id']);
        $res = $this->connect($this->a['cookies'], $place['id'], [$x['id'], $def['ports'][0]], [$y['id'], $def['ports'][1]]);
        $this->assertError($res, 404, 'NOT_FOUND');
        // 本文が誤っていても、先に 404
        $this->assertError($this->call('POST', "/places/{$place['id']}/connections", ['a' => 1], $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('POST', '/places/999999/connections', ['a' => 1], $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame(401, $this->call('POST', "/places/{$place['id']}/connections", ['a' => 1])->status);
    }

    public function testDelete(): void
    {
        [$place, $connectionId] = $this->oneConnection($this->a['cookies']);
        $res = $this->call('DELETE', "/connections/$connectionId", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame([], $this->graph($this->a['cookies'], $place['id'])['connections']);
        $this->assertSame(2, $this->rows('items'));
        // もう無い
        $this->assertError($this->call('DELETE', "/connections/$connectionId", null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testOthersConnectionIsNotFound(): void
    {
        [, $connectionId] = $this->oneConnection($this->b['cookies']);
        $theirs = $this->call('DELETE', "/connections/$connectionId", null, $this->a['cookies']);
        $this->assertError($theirs, 404, 'NOT_FOUND');
        $missing = $this->call('DELETE', '/connections/999999', null, $this->a['cookies']);
        $this->assertSame($missing->body, $theirs->body);
        foreach (['abc', '0', '01'] as $id) {
            $this->assertError($this->call('DELETE', "/connections/$id", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame(1, $this->rows('connections'));
        $this->assertSame(401, $this->call('DELETE', "/connections/$connectionId")->status);
    }

    public function testDeletingItemRemovesItsConnections(): void
    {
        [$place, , $items] = $this->oneConnection($this->a['cookies']);
        $this->assertSame(200, $this->call('DELETE', "/items/{$items[1]}", null, $this->a['cookies'])->status);
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame([], $this->graph($this->a['cookies'], $place['id'])['connections']);
    }

    public function testUsedPortIds(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $hub = $this->definitionWith($this->a['cookies'], 'device', [['usb-a', 'female'], ['usb-a', 'female'], ['usb-a', 'female']], 'ハブ');
        $mem = $this->definitionWith($this->a['cookies'], 'device', [['usb-a', 'male']], 'メモリ');
        $h1 = $this->item($this->a['cookies'], $place['id'], $hub['id']);
        $h2 = $this->item($this->a['cookies'], $other['id'], $hub['id']);
        $m1 = $this->item($this->a['cookies'], $place['id'], $mem['id']);
        $m2 = $this->item($this->a['cookies'], $other['id'], $mem['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $place['id'], [$h1['id'], $hub['ports'][2]], [$m1['id'], $mem['ports'][0]])->status);
        // b の側に出るものも数える。別の場所の実物も数える
        $this->assertSame(201, $this->connect($this->a['cookies'], $other['id'], [$m2['id'], $mem['ports'][0]], [$h2['id'], $hub['ports'][0]])->status);

        $places = new Places($this->pdo, $this->clock->closure());
        $connections = new Connections($this->pdo, $this->clock->closure(), $places, new Items($this->pdo, $this->clock->closure(), $places));
        $this->assertSame([$hub['ports'][0], $hub['ports'][2]], $connections->usedPortIds($hub['id']));
        $this->assertSame([$mem['ports'][0]], $connections->usedPortIds($mem['id']));
        $unused = $this->definitionWith($this->a['cookies'], 'device', [['usb-a', 'male']], '未使用');
        $this->assertSame([], $connections->usedPortIds($unused['id']));
    }

    /**
     * 機器 2 台を直接つないだ場所
     *
     * @param array<string,string> $cookies
     * @return array{0:array<string,mixed>, 1:int, 2:array{0:int,1:int}} 場所、結線の id、実物の id
     */
    private function oneConnection(array $cookies): array
    {
        $place = $this->place($cookies);
        $tv = $this->definitionWith($cookies, 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($cookies, 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($cookies, $place['id'], $tv['id']);
        $s = $this->item($cookies, $place['id'], $stick['id']);
        $res = $this->connect($cookies, $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $stick['ports'][0]]);
        $this->assertSame(201, $res->status);
        return [$place, $res->body['connections'][0]['id'], [$t['id'], $s['id']]];
    }

    /**
     * テレビ（HDMI メス）、スティック（HDMI メス）、HDMI ケーブル（オス 2 個）の定義と、テレビとスティックの実物、2 枚目の図
     *
     * @return array{place:array<string,mixed>, diagram:int, tv:array{id:int,ports:list<int>}, stick:array{id:int,ports:list<int>}, cable:array{id:int,ports:list<int>}, t:array<string,mixed>, s:array<string,mixed>}
     */
    private function cableFixture(): array
    {
        $c = $this->a['cookies'];
        $place = $this->place($c);
        $diagram = $this->diagram($place['id'], 'テレビまわり');
        $tv = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'スティック');
        $cable = $this->definitionWith($c, 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'HDMI ケーブル');
        // 両端の実物は、どの図にも載せない（はさんだケーブルの行だけを見るため）
        $t = $this->bareItem($c, $place['id'], $tv['id']);
        $s = $this->bareItem($c, $place['id'], $stick['id']);
        return compact('place', 'diagram', 'tv', 'stick', 'cable', 't', 's');
    }

    /** 図に載っている行（diagram_id、item_id の順） @return list<array{0:int,1:int,2:int,3:int}> */
    private function diagramItemRows(): array
    {
        return array_map(
            static fn (array $r): array => [(int) $r['diagram_id'], (int) $r['item_id'], (int) $r['x'], (int) $r['y']],
            $this->pdo->query('SELECT diagram_id, item_id, x, y FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC),
        );
    }

    /** @param array<string,mixed> $f @param array<string,mixed>|null $via @param array<string,mixed> $extra 本文の一番上の段に足すもの */
    private function connectThrough(array $f, ?array $via, array $extra): \App\Http\Response
    {
        return $this->call('POST', "/places/{$f['place']['id']}/connections", [
            'a' => ['item_id' => $f['t']['id'], 'port_id' => $f['tv']['ports'][0]],
            'b' => ['item_id' => $f['s']['id'], 'port_id' => $f['stick']['ports'][0]],
            'via' => $via,
        ] + $extra, $this->a['cookies']);
    }

    public function testNewCableGoesOnTheDiagram(): void
    {
        $f = $this->cableFixture();
        $res = $this->connectThrough($f, ['definition_id' => $f['cable']['id'], 'x' => 150, 'y' => -40], ['diagram_id' => $f['diagram']]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $cableId = $res->body['item']['id'];
        // はさんだ新しいケーブルだけが、本文の位置で載る（両端の実物は載せない）
        $this->assertSame([[$f['diagram'], $cableId, 150, -40]], $this->diagramItemRows());
        // 応答の実物に、結線図での位置は無い
        $this->assertArrayNotHasKey('x', $res->body['item']);
        $this->assertCount(2, $res->body['connections']);
    }

    public function testNewCableRequiresDiagram(): void
    {
        // 定義から新しいケーブルを作るときは、載せる図が必須（無い・null は 422。ケーブルも結線も作られない）
        $f = $this->cableFixture();
        foreach (['無い' => [], 'null' => ['diagram_id' => null]] as $label => $extra) {
            $res = $this->connectThrough($f, ['definition_id' => $f['cable']['id'], 'x' => 0, 'y' => 0], $extra);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $res->body['error']['fields'], $label);
        }
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame([], $this->diagramItemRows());
    }

    public function testDiagramIsCheckedWithoutNewCable(): void
    {
        // ケーブルを作らないとき（直接、持っているケーブル）は、diagram_id は任意。送ったときは、この場所の図かを確かめる
        $f = $this->cableFixture();
        $other = $this->place($this->a['cookies'], '実家');
        $theirs = $this->place($this->b['cookies']);
        $placed = $this->bareItem($this->a['cookies'], $f['place']['id'], $f['cable']['id']);
        foreach ([null, ['item_id' => $placed['id']]] as $via) {
            foreach ([
                '別の場所の図' => $this->wholeOf($other['id']),
                'ほかの人の図' => $this->wholeOf($theirs['id']),
                '無い図' => 999999,
                '文字' => (string) $f['diagram'],
            ] as $label => $diagramId) {
                $res = $this->connectThrough($f, $via, ['diagram_id' => $diagramId]);
                $this->assertError($res, 422, 'VALIDATION');
                $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $res->body['error']['fields'], $label);
            }
        }
        $this->assertSame(0, $this->rows('connections'));
        // この場所の図なら通る（載せるものは無いので、図の行は増えない）
        $this->assertSame(201, $this->connectThrough($f, ['item_id' => $placed['id']], ['diagram_id' => $f['diagram']])->status);
        $this->assertSame([], $this->diagramItemRows());
    }

    public function testPlacedCableIsNotAddedToTheDiagram(): void
    {
        $f = $this->cableFixture();
        $placed = $this->bareItem($this->a['cookies'], $f['place']['id'], $f['cable']['id'], ['x' => 7, 'y' => 8]);
        $res = $this->connectThrough($f, ['item_id' => $placed['id']], ['diagram_id' => $f['diagram']]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([], $this->diagramItemRows());
    }

    public function testNewCableRejectsDiagramOutsideThePlace(): void
    {
        $f = $this->cableFixture();
        $other = $this->place($this->a['cookies'], '実家');
        $theirs = $this->place($this->b['cookies']);
        foreach ([
            '別の場所の図' => $this->wholeOf($other['id']),
            'ほかの人の図' => $this->wholeOf($theirs['id']),
            '無い図' => 999999,
            '文字' => (string) $f['diagram'],
            'ゼロ' => 0,
        ] as $label => $diagramId) {
            $res = $this->connectThrough($f, ['definition_id' => $f['cable']['id'], 'x' => 0, 'y' => 0], ['diagram_id' => $diagramId]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $res->body['error']['fields'], $label);
        }
        // ケーブルの実物も、結線も作られない
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame([], $this->diagramItemRows());
    }
}
