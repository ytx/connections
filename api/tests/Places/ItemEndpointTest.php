<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Items;

final class ItemEndpointTest extends PlaceCase
{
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

    /** @return array<string,mixed> ケーブルの定義（Detail） */
    private function cable(array $cookies): array
    {
        return $this->create($cookies, [
            'kind' => 'cable', 'name' => 'HDMI ケーブル', 'maker' => '', 'model' => '', 'cable_length_cm' => 180,
            'width_cm' => null, 'depth_cm' => null,
            'ports' => [
                ['label' => '端 A', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => ''],
                ['label' => '端 B', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => ''],
            ],
        ]);
    }

    /** @return list<array<string,mixed>> */
    private function itemRows(): array
    {
        return $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function testCreateAppearsInGraph(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $this->clock->advance(60);
        // 画面が送るキー（diagram_id、definition_id、name、x、y、cable_length_cm）が、そのまま通る
        $whole = $this->wholeOf($place['id']);
        $res = $this->call('POST', "/places/{$place['id']}/items", [
            'diagram_id' => $whole, 'definition_id' => $def['id'], 'name' => ' 机のハブ ', 'x' => 120, 'y' => -40, 'cable_length_cm' => null,
        ], $this->a['cookies']);
        $this->assertSame(201, $res->status);
        $item = $res->body['item'];
        $this->assertIsInt($item['id']);
        // 実物の応答に、結線図での位置（x、y）は無い（位置は diagram_items の行）
        $this->assertSame(
            ['id' => $item['id'], 'definition_id' => $def['id'], 'name' => '机のハブ', 'cable_length_cm' => null,
                'room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null],
            $item,
        );
        $definition = $res->body['definition'];
        $this->assertSame(['id', 'kind', 'maker', 'model', 'name', 'cable_length_cm', 'width_cm', 'depth_cm', 'height_cm', 'ports'], array_keys($definition));
        $this->assertSame([$def['id'], 'device', 'Anker', 'A8381', 'USB ハブ', null], array_slice(array_values($definition), 0, 6));
        $this->assertSame(['入力', '出力 1'], array_column($definition['ports'], 'label'));
        $this->assertSame(['id', 'port_key', 'label', 'shape', 'gender', 'standard', 'direction'], array_keys($definition['ports'][0]));

        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$item], $graph['items']);
        $this->assertSame([$definition], $graph['definitions']);
        $this->assertSame([['diagram_id' => $whole, 'item_id' => $item['id'], 'x' => 120, 'y' => -40]], $graph['diagram_items']);
        $row = $this->itemRows()[0];
        $this->assertSame([(string) $place['id'], '2026-01-01 00:01:00', '2026-01-01 00:01:00'], [(string) $row['place_id'], $row['created_at'], $row['updated_at']]);
        $this->assertSame(1, $this->call('GET', '/places', null, $this->a['cookies'])->body['places'][0]['item_count']);
    }

    public function testSameDefinitionTwice(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $one = $this->item($this->a['cookies'], $place['id'], $def['id'], ['name' => '1 台目']);
        $two = $this->item($this->a['cookies'], $place['id'], $def['id'], ['name' => '2 台目', 'x' => 300]);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$one, $two], $graph['items']);
        $this->assertCount(1, $graph['definitions']);
    }

    public function testUpdateNameAndLength(): void
    {
        $place = $this->place($this->a['cookies']);
        $cable = $this->cable($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $cable['id'], ['x' => 5, 'y' => 6, 'cable_length_cm' => 50]);
        $this->assertSame(50.0, $item['cable_length_cm']);
        $this->clock->advance(3600);
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => '裏の線', 'cable_length_cm' => 250.55], $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $expected = ['id' => $item['id'], 'definition_id' => $cable['id'], 'name' => '裏の線', 'cable_length_cm' => 250.6,
            'room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null];
        $this->assertSame(['item' => $expected], $res->body);
        $this->assertSame([$expected], $this->graph($this->a['cookies'], $place['id'])['items']);
        $this->assertSame('2026-01-01 01:00:00', $this->itemRows()[0]['updated_at']);

        // 名前と長さを空にする（定義の名前と長さに戻る）
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => '', 'cable_length_cm' => null], $this->a['cookies']);
        $this->assertSame(['name' => null, 'cable_length_cm' => null], array_intersect_key($res->body['item'], ['name' => 1, 'cable_length_cm' => 1]));
        // 同じ内容を同じ時刻に送っても 200
        $this->assertSame(200, $this->call('PUT', "/items/{$item['id']}", ['name' => null, 'cable_length_cm' => null], $this->a['cookies'])->status);
    }

    public function testUpdateValidates(): void
    {
        $place = $this->place($this->a['cookies']);
        $cable = $this->cable($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $cable['id'], ['name' => '元']);
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => str_repeat('あ', 101), 'cable_length_cm' => 0], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([
            'name' => '名前は 100 文字以内で入れてください',
            'cable_length_cm' => '0.1 から 9999.9 の間で入れてください',
        ], $res->body['error']['fields']);
        $this->assertSame('元', $this->itemRows()[0]['name']);
    }

    public function testUpdateRequiresBothKeys(): void
    {
        // 名前だけを送って、長さが黙って消えないように、両方の欄を求める（値の null は許す）
        $place = $this->place($this->a['cookies']);
        $cable = $this->cable($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $cable['id'], ['name' => '元', 'cable_length_cm' => 50]);
        $before = $this->itemRows();
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => 'x'], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['cable_length_cm' => 'この欄を送ってください'], $res->body['error']['fields']);
        $res = $this->call('PUT', "/items/{$item['id']}", ['cable_length_cm' => null], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['name' => 'この欄を送ってください'], $res->body['error']['fields']);
        $this->assertSame($before, $this->itemRows());
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => null, 'cable_length_cm' => null], $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame([null, null], [$res->body['item']['name'], $res->body['item']['cable_length_cm']]);
    }

    public function testLengthOnDeviceIsDropped(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id'], ['cable_length_cm' => 180]);
        $this->assertNull($item['cable_length_cm']);
        $this->assertNull($this->itemRows()[0]['cable_length_cm']);
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => null, 'cable_length_cm' => 'abc'], $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertNull($res->body['item']['cable_length_cm']);
        $this->assertNull($this->itemRows()[0]['cable_length_cm']);
    }

    public function testDelete(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $one = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $two = $this->item($this->a['cookies'], $place['id'], $def['id']);
        // 結線（Task 6 の API の代わりに、行を直接入れる）
        $ports = $this->pdo->query('SELECT id FROM definition_ports ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN);
        $this->pdo->prepare(
            'INSERT INTO connections (place_id, a_item_id, a_port_id, b_item_id, b_port_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        )->execute([$place['id'], $one['id'], $ports[0], $two['id'], $ports[1], '2026-01-01 00:00:00']);

        $res = $this->call('DELETE', "/items/{$one['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([$two], $this->graph($this->a['cookies'], $place['id'])['items']);
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertError($this->call('DELETE', "/items/{$one['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testOthersPlaceIsNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->b['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/items", ['definition_id' => $def['id'], 'name' => null, 'x' => 0, 'y' => 0], $this->b['cookies']);
        $this->assertError($res, 404, 'NOT_FOUND');
        // 本文が誤っていても 404（場所があることを教えない）
        $this->assertError($this->call('POST', "/places/{$place['id']}/items", ['x' => 'a'], $this->b['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('POST', "/places/$id/items", ['definition_id' => $def['id'], 'x' => 0, 'y' => 0], $this->b['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame(0, $this->rows('items'));
    }

    public function testDefinitionMustBeMine(): void
    {
        $place = $this->place($this->a['cookies']);
        $others = $this->create($this->b['cookies']);
        $whole = $this->wholeOf($place['id']);
        foreach ([$others['id'], $others['id'] + 1000, '1', 0, -1, null, 1.0] as $definitionId) {
            $res = $this->call('POST', "/places/{$place['id']}/items", ['diagram_id' => $whole, 'definition_id' => $definitionId, 'name' => null, 'x' => 0, 'y' => 0], $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['definition_id' => '自分の定義を選んでください'], $res->body['error']['fields']);
        }
        // 隠された、ほかの人の定義も同じ
        $hidden = $this->insertDefinition($this->b['id'], ['hidden_at' => '2026-01-01 00:00:00']);
        $res = $this->call('POST', "/places/{$place['id']}/items", ['diagram_id' => $whole, 'definition_id' => $hidden, 'name' => null, 'x' => 0, 'y' => 0], $this->a['cookies']);
        $this->assertSame(['definition_id' => '自分の定義を選んでください'], $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('items'));
    }

    public function testHiddenOwnDefinitionCanBePlaced(): void
    {
        $place = $this->place($this->a['cookies']);
        $hidden = $this->insertDefinition($this->a['id'], ['hidden_at' => '2026-01-01 00:00:00']);
        $item = $this->item($this->a['cookies'], $place['id'], $hidden);
        $this->assertSame($hidden, $item['definition_id']);
        $this->assertSame([$hidden], array_column($this->graph($this->a['cookies'], $place['id'])['definitions'], 'id'));
    }

    public function testCreateValidates(): void
    {
        $place = $this->place($this->a['cookies']);
        $cable = $this->cable($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/items", [
            'diagram_id' => $this->wholeOf($place['id']), 'definition_id' => $cable['id'], 'name' => "a\tb", 'x' => 1.5, 'y' => '10', 'cable_length_cm' => 10000,
        ], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([
            'name' => '名前に使えない文字が入っています',
            'x' => '位置は -100000 から 100000 の整数で送ってください',
            'y' => '位置は -100000 から 100000 の整数で送ってください',
            'cable_length_cm' => '0.1 から 9999.9 の間で入れてください',
        ], $res->body['error']['fields']);
        $this->assertSame(0, $this->rows('items'));
    }

    public function testOthersItemIsNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id'], ['name' => '元']);
        $before = $this->itemRows();
        $this->assertError($this->call('PUT', "/items/{$item['id']}", ['name' => '乗っ取り'], $this->b['cookies']), 404, 'NOT_FOUND');
        // 本文が誤っていても 404
        $this->assertError($this->call('PUT', "/items/{$item['id']}", ['name' => str_repeat('a', 101)], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/items/{$item['id']}", null, $this->b['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('PUT', "/items/$id", ['name' => 'x'], $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/items/$id", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame($before, $this->itemRows());
    }

    public function testRequiresLogin(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->assertError($this->call('GET', "/places/{$place['id']}/graph"), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('POST', "/places/{$place['id']}/items", ['definition_id' => $def['id'], 'x' => 0, 'y' => 0]), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', "/items/{$item['id']}", ['name' => 'x']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', "/items/{$item['id']}"), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, $this->rows('items'));
    }

    public function testLimit(): void
    {
        $this->assertSame(300, Items::MAX_PER_PLACE);
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)'
        );
        for ($i = 1; $i < Items::MAX_PER_PLACE; $i++) {
            $st->execute([$place['id'], $def['id'], '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $this->item($this->a['cookies'], $place['id'], $def['id']);   // 300 個目は置ける
        $res = $this->call('POST', "/places/{$place['id']}/items", ['diagram_id' => $this->wholeOf($place['id']), 'definition_id' => $def['id'], 'name' => null, 'x' => 0, 'y' => 0], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所に置ける実物は 300 個までです', $res->body['error']['message']);
        $this->assertSame(300, $this->rows('items'));
        // 上限は場所ごと
        $other = $this->place($this->a['cookies'], '実家');
        $this->item($this->a['cookies'], $other['id'], $def['id']);
        $this->assertCount(300, $this->graph($this->a['cookies'], $place['id'])['items']);
    }

    public function testOldLayoutRouteIsGone(): void
    {
        // 場所ごとの位置の保存（区切り 6 まで）は無くなった。位置の保存は PUT /diagrams/{id}/layout
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id'], ['x' => 1, 'y' => 2]);
        $before = $this->diagramItemRows();
        $res = $this->call('PUT', "/places/{$place['id']}/layout", ['items' => [['id' => $item['id'], 'x' => 9, 'y' => 9]]], $this->a['cookies']);
        $this->assertError($res, 404, 'NOT_FOUND');
        $this->assertSame($before, $this->diagramItemRows());
    }

    /** 図に載っている行（diagram_id、item_id の順） @return list<array{0:int,1:int,2:int,3:int}> 図の id、実物の id、x、y */
    private function diagramItemRows(): array
    {
        return array_map(
            static fn (array $r): array => [(int) $r['diagram_id'], (int) $r['item_id'], (int) $r['x'], (int) $r['y']],
            $this->pdo->query('SELECT diagram_id, item_id, x, y FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC),
        );
    }

    public function testCreateOnDiagram(): void
    {
        $place = $this->place($this->a['cookies']);
        $diagram = $this->diagram($place['id'], 'テレビまわり');
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id'], ['x' => 120, 'y' => -40, 'diagram_id' => $diagram]);
        // その図に、本文の位置で載る（ほかの図、「全体」には載らない）。実物の行と応答には、結線図での位置を持たない
        $this->assertSame([[$diagram, $item['id'], 120, -40]], $this->diagramItemRows());
        $this->assertArrayNotHasKey('x', $item);
        $this->assertArrayNotHasKey('y', $item);
        $this->assertArrayNotHasKey('diagram_x', $this->itemRows()[0]);
        $this->assertSame(
            [['diagram_id' => $diagram, 'item_id' => $item['id'], 'x' => 120, 'y' => -40]],
            $this->graph($this->a['cookies'], $place['id'])['diagram_items'],
        );
    }

    public function testCreateRequiresDiagram(): void
    {
        // 結線図での位置は、図の行にしか無いので、載せる図は必須（無い・null は 422。実物は作られない）
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $body = ['definition_id' => $def['id'], 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null];
        foreach (['無い' => $body, 'null' => $body + ['diagram_id' => null]] as $label => $sent) {
            $res = $this->call('POST', "/places/{$place['id']}/items", $sent, $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $res->body['error']['fields'], $label);
        }
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame([], $this->diagramItemRows());
    }

    public function testCreateRequiresPosition(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/items", ['diagram_id' => $this->wholeOf($place['id']), 'definition_id' => $def['id']], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['x', 'y'], array_keys($res->body['error']['fields']));
        $this->assertSame(0, $this->rows('items'));
    }

    public function testCreateRejectsUnknownKeys(): void
    {
        // 一番上の段の余計なキーは 422（ほかの入力と同じ決まり）。打ち間違い（"diagramId" など）を黙って捨てない
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $body = ['diagram_id' => $this->wholeOf($place['id']), 'definition_id' => $def['id'], 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null];
        foreach ([['room_id' => 1], ['diagramId' => 1], ['X' => 0]] as $extra) {
            $res = $this->call('POST', "/places/{$place['id']}/items", $body + $extra, $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['body' => '知らない項目があります'], $res->body['error']['fields']);
        }
        $this->assertSame(0, $this->rows('items'));
        // name と cable_length_cm は、省いてもよい
        $res = $this->call('POST', "/places/{$place['id']}/items", array_diff_key($body, ['name' => 1, 'cable_length_cm' => 1]), $this->a['cookies']);
        $this->assertSame(201, $res->status);
    }

    public function testCreateRejectsDiagramOutsideThePlace(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $theirs = $this->place($this->b['cookies']);
        $def = $this->create($this->a['cookies']);
        foreach ([
            '別の場所の図' => $this->wholeOf($other['id']),
            'ほかの人の図' => $this->wholeOf($theirs['id']),
            '無い図' => 999999,
            '文字' => (string) $this->wholeOf($place['id']),
            'ゼロ' => 0,
            '小数' => 1.5,
        ] as $label => $diagramId) {
            $res = $this->call('POST', "/places/{$place['id']}/items", [
                'definition_id' => $def['id'], 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null, 'diagram_id' => $diagramId,
            ], $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $res->body['error']['fields'], $label);
        }
        // 実物は作られない
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame([], $this->diagramItemRows());
    }
}
