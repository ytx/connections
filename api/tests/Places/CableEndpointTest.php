<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Items;

/** ケーブルをはさむ結線と、ケーブルの取り替え（swap） */
final class CableEndpointTest extends PlaceCase
{
    private const VIA_MESSAGE = 'ポートが 2 個のケーブルを選んでください';

    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;
    /** @var array<string,mixed> */
    private array $place;
    /** @var array{id:int, ports:list<int>} */
    private array $tv;
    /** @var array{id:int, ports:list<int>} */
    private array $monitor;
    /** @var array{id:int, ports:list<int>} DisplayPort オス、HDMI オス */
    private array $dpHdmi;
    /** @var array<string,mixed> */
    private array $t;
    /** @var array<string,mixed> */
    private array $m;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
        $c = $this->a['cookies'];
        $this->place = $this->place($c);
        $this->tv = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'テレビ');
        $this->monitor = $this->definitionWith($c, 'device', [['displayport', 'female']], 'モニタ');
        $this->dpHdmi = $this->definitionWith($c, 'cable', [['displayport', 'male'], ['hdmi', 'male']], 'DP-HDMI ケーブル');
        $this->t = $this->item($c, $this->place['id'], $this->tv['id'], ['x' => 0, 'y' => 0]);
        $this->m = $this->item($c, $this->place['id'], $this->monitor['id'], ['x' => 300, 'y' => 0]);
    }

    public function testViaNewCableFromDefinition(): void
    {
        $res = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 150, 'y' => 40]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame(2, $this->rows('connections'));

        $item = $res->body['item'];
        $this->assertSame(['definition_id' => $this->dpHdmi['id'], 'name' => null, 'x' => 150, 'y' => 40, 'cable_length_cm' => null,
            'room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null], array_diff_key($item, ['id' => 0]));
        $this->assertSame($this->dpHdmi['id'], $res->body['definition']['id']);
        $this->assertSame('cable', $res->body['definition']['kind']);
        $this->assertSame($this->dpHdmi['ports'], array_column($res->body['definition']['ports'], 'id'));

        // サーバが合う向きを選ぶ：HDMI オス（2 個目）をテレビに、DisplayPort オス（1 個目）をモニタに
        $ids = array_map('intval', $this->pdo->query('SELECT id FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN));
        $expected = [
            ['id' => $ids[0], 'a' => ['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]], 'b' => ['item_id' => $item['id'], 'port_id' => $this->dpHdmi['ports'][1]], 'warning' => null],
            ['id' => $ids[1], 'a' => ['item_id' => $item['id'], 'port_id' => $this->dpHdmi['ports'][0]], 'b' => ['item_id' => $this->m['id'], 'port_id' => $this->monitor['ports'][0]], 'warning' => null],
        ];
        $this->assertSame($expected, $res->body['connections']);
        $graph = $this->graph($this->a['cookies'], $this->place['id']);
        $this->assertSame($expected, $graph['connections']);
        $this->assertSame($item, $graph['items'][2]);
    }

    public function testViaPlacedCable(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id'], ['x' => 7, 'y' => 8]);
        $res = $this->connectTvMonitor(['item_id' => $cable['id']]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNull($res->body['item']);
        $this->assertNull($res->body['definition']);
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame([
            [$this->t['id'], $this->tv['ports'][0], $cable['id'], $this->dpHdmi['ports'][1], null],
            [$cable['id'], $this->dpHdmi['ports'][0], $this->m['id'], $this->monitor['ports'][0], null],
        ], array_map(self::flat(...), $res->body['connections']));
    }

    public function testHiddenOwnDefinitionCanBeUsed(): void
    {
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $this->dpHdmi['id']]);
        $this->assertSame(201, $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0])->status);
    }

    public function testCableWithThreePortsIsRejected(): void
    {
        $y = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['displayport', 'male'], ['usb-a', 'male']], '分岐ケーブル');
        $placed = $this->item($this->a['cookies'], $this->place['id'], $y['id']);
        foreach ([['definition_id' => $y['id'], 'x' => 0, 'y' => 0], ['item_id' => $placed['id']]] as $via) {
            $this->assertVia($this->connectTvMonitor($via), self::VIA_MESSAGE);
        }
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testNonCableIsRejected(): void
    {
        $adapter = $this->definitionWith($this->a['cookies'], 'adapter', [['hdmi', 'male'], ['displayport', 'male']], 'アダプタ');
        $placed = $this->item($this->a['cookies'], $this->place['id'], $adapter['id']);
        foreach ([['definition_id' => $adapter['id'], 'x' => 0, 'y' => 0], ['item_id' => $placed['id']]] as $via) {
            $this->assertVia($this->connectTvMonitor($via), self::VIA_MESSAGE);
        }
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testCableAlreadyConnectedIsRejected(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id']);
        $tv2 = $this->item($this->a['cookies'], $this->place['id'], $this->tv['id']);
        // ケーブルの片方だけをつなぐ
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$tv2['id'], $this->tv['ports'][0]], [$cable['id'], $this->dpHdmi['ports'][1]])->status);
        $this->assertVia($this->connectTvMonitor(['item_id' => $cable['id']]), 'つながっていないケーブルを選んでください');
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testCableMustNotBeAnEnd(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id']);
        $res = $this->connect($this->a['cookies'], $this->place['id'], [$cable['id'], $this->dpHdmi['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]], ['item_id' => $cable['id']]);
        $this->assertVia($res, 'つなぐ実物とは別のケーブルを選んでください');
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testCableOutsideThePlaceLooksTheSame(): void
    {
        $other = $this->place($this->a['cookies'], '実家');
        $elsewhere = $this->item($this->a['cookies'], $other['id'], $this->dpHdmi['id']);
        $theirsPlace = $this->place($this->b['cookies']);
        $theirsDef = $this->definitionWith($this->b['cookies'], 'cable', [['displayport', 'male'], ['hdmi', 'male']]);
        $theirs = $this->item($this->b['cookies'], $theirsPlace['id'], $theirsDef['id']);
        $bodies = [];
        foreach ([
            ['item_id' => $elsewhere['id']],
            ['item_id' => $theirs['id']],
            ['item_id' => 999999],
            ['definition_id' => $theirsDef['id'], 'x' => 0, 'y' => 0],
            ['definition_id' => 999999, 'x' => 0, 'y' => 0],
        ] as $via) {
            $res = $this->connectTvMonitor($via);
            $this->assertVia($res, self::VIA_MESSAGE);
            $bodies[] = $res->body;
        }
        $this->assertCount(1, array_unique(array_map('json_encode', $bodies)));
        $this->assertSame(4, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testTakenPortRollsBackTheNewCable(): void
    {
        // モニタ（B の側）のポートをふさいでおく
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$cable['id'], $this->dpHdmi['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]])->status);
        $res = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0]);
        $this->assertError($res, 409, 'PORT_TAKEN');
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testTooManyItemsRollsBack(): void
    {
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, diagram_x, diagram_y, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, 0, 0, NULL, ?, ?)'
        );
        for ($i = $this->rows('items'); $i < Items::MAX_PER_PLACE; $i++) {
            $st->execute([$this->place['id'], $this->tv['id'], '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $res = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0]);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所に置ける実物は 300 個までです', $res->body['error']['message']);
        $this->assertSame(Items::MAX_PER_PLACE, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testSameItemThroughCable(): void
    {
        $sw = $this->definitionWith($this->a['cookies'], 'device', [['rj45', 'female'], ['rj45', 'female']], 'スイッチ');
        $lan = $this->definitionWith($this->a['cookies'], 'cable', [['rj45', 'male'], ['rj45', 'male']], 'LAN ケーブル');
        $s = $this->item($this->a['cookies'], $this->place['id'], $sw['id']);
        $res = $this->connect($this->a['cookies'], $this->place['id'], [$s['id'], $sw['ports'][0]], [$s['id'], $sw['ports'][1]], ['definition_id' => $lan['id'], 'x' => 0, 'y' => 0]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $cable = $res->body['item']['id'];
        $this->assertSame([
            [$s['id'], $sw['ports'][0], $cable, $lan['ports'][0], null],
            [$cable, $lan['ports'][1], $s['id'], $sw['ports'][1], null],
        ], array_map(self::flat(...), $res->body['connections']));
    }

    public function testSwapToAnotherDefinition(): void
    {
        $old = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 150, 'y' => 40])->body['item'];
        // 替わりは HDMI オスが 2 つ。並びが同じ番目へ移すので、モニタの側は形が合わなくなる
        $hdmi = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'HDMI ケーブル');
        $res = $this->call('POST', "/items/{$old['id']}/swap", ['definition_id' => $hdmi['id']], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $new = $res->body['item'];
        $this->assertNotSame($old['id'], $new['id']);
        $this->assertSame([$hdmi['id'], 150, 40], [$new['definition_id'], $new['x'], $new['y']]);
        $this->assertSame($hdmi['id'], $res->body['definition']['id']);
        $expected = [
            [$this->t['id'], $this->tv['ports'][0], $new['id'], $hdmi['ports'][1], null],
            [$new['id'], $hdmi['ports'][0], $this->m['id'], $this->monitor['ports'][0], 'shape'],
        ];
        $this->assertSame($expected, array_map(self::flat(...), $res->body['connections']));

        $graph = $this->graph($this->a['cookies'], $this->place['id']);
        $this->assertSame($expected, array_map(self::flat(...), $graph['connections']));
        // 元のケーブルは、つながっていない実物として残る
        $this->assertContains($old, $graph['items']);
        $this->assertSame(4, $this->rows('items'));
        $this->assertSame(2, $this->rows('connections'));
        // 結線の id は変わらない（行を書き換える）
        $this->assertSame(array_column($res->body['connections'], 'id'), array_column($graph['connections'], 'id'));
    }

    public function testSwapToPlacedCable(): void
    {
        $old = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0])->body['item'];
        $spare = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id'], ['x' => 9, 'y' => 9]);
        $res = $this->call('POST', "/items/{$old['id']}/swap", ['item_id' => $spare['id']], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNull($res->body['item']);
        $this->assertNull($res->body['definition']);
        $this->assertSame([
            [$this->t['id'], $this->tv['ports'][0], $spare['id'], $this->dpHdmi['ports'][1], null],
            [$spare['id'], $this->dpHdmi['ports'][0], $this->m['id'], $this->monitor['ports'][0], null],
        ], array_map(self::flat(...), $res->body['connections']));
        $this->assertSame(4, $this->rows('items'));
    }

    public function testSwapHalfConnectedCable(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id'], ['x' => 5, 'y' => 6]);
        // ケーブルが b の側
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$cable['id'], $this->dpHdmi['ports'][1]])->status);
        $hdmi = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'female']], 'HDMI 延長');
        $res = $this->call('POST', "/items/{$cable['id']}/swap", ['definition_id' => $hdmi['id']], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $new = $res->body['item'];
        $this->assertSame([5, 6], [$new['x'], $new['y']]);
        // 2 個目のポートへ移る。HDMI メスとメスなので gender
        $this->assertSame([[$this->t['id'], $this->tv['ports'][0], $new['id'], $hdmi['ports'][1], 'gender']], array_map(self::flat(...), $res->body['connections']));
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testSwapErrors(): void
    {
        $c = $this->a['cookies'];
        $old = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0])->body['item'];
        $loose = $this->item($c, $this->place['id'], $this->dpHdmi['id']);
        $busy = $this->item($c, $this->place['id'], $this->dpHdmi['id']);
        $tv2 = $this->item($c, $this->place['id'], $this->tv['id']);
        $this->assertSame(201, $this->connect($c, $this->place['id'], [$tv2['id'], $this->tv['ports'][0]], [$busy['id'], $this->dpHdmi['ports'][1]])->status);
        $three = $this->definitionWith($c, 'cable', [['hdmi', 'male'], ['hdmi', 'male'], ['hdmi', 'male']], '3 ポート');
        $theirsDef = $this->definitionWith($this->b['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']]);
        $before = [$this->rows('items'), $this->rows('connections'), $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC)];

        $itemMessage = 'ポートが 2 個で、つながっているケーブルを選んでください';
        $cases = [
            [$old['id'], ['item_id' => $old['id']], ['via' => '同じケーブルには替えられません']],
            [$old['id'], ['item_id' => $busy['id']], ['via' => 'つながっていないケーブルを選んでください']],
            [$old['id'], ['definition_id' => $three['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['definition_id' => $theirsDef['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['definition_id' => $this->tv['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['item_id' => $this->m['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], [], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['item_id' => $loose['id'], 'definition_id' => $this->dpHdmi['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['item_id' => (string) $loose['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['Item_id' => $loose['id']], ['via' => self::VIA_MESSAGE]],
            [$old['id'], ['item_id' => $loose['id'], 'via' => null], ['via' => self::VIA_MESSAGE]],
            // 元の実物の条件
            [$loose['id'], ['definition_id' => $this->dpHdmi['id']], ['item' => $itemMessage]],
            [$this->t['id'], ['definition_id' => $this->dpHdmi['id']], ['item' => $itemMessage]],
        ];
        foreach ($cases as $i => [$target, $body, $fields]) {
            $res = $this->call('POST', "/items/$target/swap", $body, $c);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame($fields, $res->body['error']['fields'], "case $i");
        }
        $this->assertSame($before, [$this->rows('items'), $this->rows('connections'), $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC)]);
    }

    public function testSwapOthersItemIsNotFound(): void
    {
        $old = $this->connectTvMonitor(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0])->body['item'];
        $theirsDef = $this->definitionWith($this->b['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']]);
        $theirs = $this->call('POST', "/items/{$old['id']}/swap", ['definition_id' => $theirsDef['id']], $this->b['cookies']);
        $this->assertError($theirs, 404, 'NOT_FOUND');
        // 本文が誤っていても、先に 404
        $this->assertError($this->call('POST', "/items/{$old['id']}/swap", [], $this->b['cookies']), 404, 'NOT_FOUND');
        $missing = $this->call('POST', '/items/999999/swap', ['definition_id' => $theirsDef['id']], $this->b['cookies']);
        $this->assertSame($missing->body, $theirs->body);
        $this->assertSame(3, $this->rows('items'));
        $this->assertSame([$old['id']], array_map('intval', $this->pdo->query('SELECT DISTINCT b_item_id FROM connections WHERE a_item_id = ' . $this->t['id'])->fetchAll(\PDO::FETCH_COLUMN)));
    }

    /** @param array<string,mixed>|null $via */
    private function connectTvMonitor(?array $via): \App\Http\Response
    {
        return $this->connect($this->a['cookies'], $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]], $via);
    }

    private function assertVia(\App\Http\Response $res, string $message): void
    {
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['via' => $message], $res->body['error']['fields']);
    }

    /** @param array<string,mixed> $c @return array{0:int,1:int,2:int,3:int,4:?string} */
    private static function flat(array $c): array
    {
        return [$c['a']['item_id'], $c['a']['port_id'], $c['b']['item_id'], $c['b']['port_id'], $c['warning']];
    }
}
