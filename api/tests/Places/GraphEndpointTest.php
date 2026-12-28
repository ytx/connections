<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Connections;
use App\Places\DiagramLines;
use App\Places\Diagrams;
use App\Places\Furniture;
use App\Places\Graph;
use App\Places\Items;
use App\Places\Places;
use App\Places\Rooms;

final class GraphEndpointTest extends PlaceCase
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

    public function testEmptyPlace(): void
    {
        $place = $this->place($this->a['cookies'], '書斎');
        $this->assertSame(
            [
                'place' => ['id' => $place['id'], 'name' => '書斎'], 'definitions' => [], 'items' => [], 'connections' => [], 'rooms' => [], 'furniture' => [],
                // 場所を作ると「全体」の図が 1 枚できる
                'diagrams' => [['id' => $this->wholeOf($place['id']), 'name' => '全体']], 'diagram_items' => [], 'diagram_lines' => [],
            ],
            $this->graph($this->a['cookies'], $place['id']),
        );
    }

    public function testDefinitionsAreListedOnce(): void
    {
        $place = $this->place($this->a['cookies']);
        $hub = $this->create($this->a['cookies']);
        $cable = $this->create($this->a['cookies'], [
            'kind' => 'cable', 'maker' => 'Acme', 'model' => 'C-1', 'name' => 'USB ケーブル', 'cable_length_cm' => 100,
            'ports' => [
                ['label' => 'B 端', 'shape' => 'usb-c', 'gender' => 'male', 'standard' => ''],
                ['label' => 'A 端', 'shape' => 'usb-a', 'gender' => 'male', 'standard' => 'USB 2.0'],
            ],
        ]);
        // 使っていない定義は出さない
        $this->create($this->a['cookies'], ['name' => '使っていない']);
        $i1 = $this->item($this->a['cookies'], $place['id'], $cable['id'], ['cable_length_cm' => 30]);
        $i2 = $this->item($this->a['cookies'], $place['id'], $hub['id'], ['name' => 'ハブ']);
        $i3 = $this->item($this->a['cookies'], $place['id'], $cable['id']);

        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$i1, $i2, $i3], $graph['items']);
        // 実物に、結線図での位置（x、y）は無い（図ごとの位置は diagram_items）
        $this->assertSame(
            ['id', 'definition_id', 'name', 'cable_length_cm', 'room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'],
            array_keys($graph['items'][0]),
        );
        $this->assertSame([], $graph['connections']);
        $this->assertCount(2, $graph['definitions']);
        // 定義は id の順
        $this->assertSame([$hub['id'], $cable['id']], array_column($graph['definitions'], 'id'));
        $byId = array_column($graph['definitions'], null, 'id');

        $ports = $this->pdo->query('SELECT id, definition_id, port_key FROM definition_ports ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
        $rowIds = [];
        foreach ($ports as $p) {
            $rowIds[$p['port_key']] = (int) $p['id'];
        }
        $c = $byId[$cable['id']];
        $this->assertSame([
            'id' => $cable['id'], 'kind' => 'cable', 'maker' => 'Acme', 'model' => 'C-1', 'name' => 'USB ケーブル', 'cable_length_cm' => 100.0,
            'width_cm' => 12.5, 'depth_cm' => 4.0, 'height_cm' => null,
            'ports' => [
                ['id' => $rowIds[$cable['ports'][0]['port_key']], 'port_key' => $cable['ports'][0]['port_key'], 'label' => 'B 端', 'shape' => 'usb-c', 'gender' => 'male', 'standard' => '', 'direction' => 'none'],
                ['id' => $rowIds[$cable['ports'][1]['port_key']], 'port_key' => $cable['ports'][1]['port_key'], 'label' => 'A 端', 'shape' => 'usb-a', 'gender' => 'male', 'standard' => 'USB 2.0', 'direction' => 'none'],
            ],
        ], $c);
        $h = $byId[$hub['id']];
        $this->assertSame(['入力', '出力 1'], array_column($h['ports'], 'label'));
        $this->assertSame(['in', 'none'], array_column($h['ports'], 'direction'));
        $this->assertNull($h['cable_length_cm']);
        foreach ($h['ports'] as $p) {
            $this->assertSame($rowIds[$p['port_key']], $p['id']);
        }
    }

    public function testPortsFollowTheirOrder(): void
    {
        $place = $this->place($this->a['cookies']);
        $hub = $this->create($this->a['cookies']);
        $this->item($this->a['cookies'], $place['id'], $hub['id']);
        // ポートの並びを入れ替えて保存する
        $body = $this->sample(['version' => 1, 'ports' => array_reverse($hub['ports'])]);
        $this->assertSame(200, $this->call('PUT', "/definitions/{$hub['id']}", $body, $this->a['cookies'])->status);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame(['出力 1', '入力'], array_column($graph['definitions'][0]['ports'], 'label'));
    }

    public function testRenamedPortAppears(): void
    {
        $place = $this->place($this->a['cookies']);
        $hub = $this->create($this->a['cookies']);
        $this->item($this->a['cookies'], $place['id'], $hub['id']);
        $before = $this->graph($this->a['cookies'], $place['id'])['definitions'][0]['ports'];
        $ports = $hub['ports'];
        $ports[0]['label'] = '電源入力';
        $res = $this->call('PUT', "/definitions/{$hub['id']}", $this->sample(['version' => 1, 'ports' => $ports]), $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $after = $this->graph($this->a['cookies'], $place['id'])['definitions'][0]['ports'];
        $this->assertSame(['電源入力', '出力 1'], array_column($after, 'label'));
        // 行の id は保たれる（結線が指す先が変わらない）
        $this->assertSame(array_column($before, 'id'), array_column($after, 'id'));
    }

    /** 製品名もポートの名前も空の定義の実物が、図の応答に、そのまま（空のまま）出る */
    public function testDefinitionWithoutNameAppears(): void
    {
        $c = $this->a['cookies'];
        $place = $this->place($c);
        $def = $this->create($c, ['kind' => 'device', 'model' => 'ABC-1', 'name' => '', 'width_cm' => null, 'depth_cm' => null, 'ports' => [
            ['label' => '', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'in'],
        ]]);
        $this->item($c, $place['id'], $def['id']);
        $graph = $this->graph($c, $place['id']);
        $this->assertCount(1, $graph['definitions']);
        $this->assertSame(['ABC-1', ''], [$graph['definitions'][0]['model'], $graph['definitions'][0]['name']]);
        $this->assertSame([''], array_column($graph['definitions'][0]['ports'], 'label'));
    }

    public function testOthersPlaceIsNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->assertError($this->call('GET', "/places/{$place['id']}/graph", null, $this->b['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('GET', "/places/$id/graph", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
    }

    public function testNoOwnerInResponse(): void
    {
        $place = $this->place($this->a['cookies']);
        $hub = $this->create($this->a['cookies']);
        $this->item($this->a['cookies'], $place['id'], $hub['id']);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $keys = [];
        array_walk_recursive($graph, static function (mixed $v, int|string $k) use (&$keys): void {
            $keys[] = $k;
        });
        $json = json_encode($graph, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString('owner', $json);
        $this->assertStringNotContainsString('place_id', $json);
        $this->assertNotContains('owner_id', $keys);
    }

    public function testDefinitionApiHidesPortRowIds(): void
    {
        // 定義の API の応答には、ポートの行の id を出さない（graph だけが出す）
        $hub = $this->create($this->a['cookies']);
        foreach ($hub['ports'] as $p) {
            $this->assertArrayNotHasKey('id', $p);
        }
        $shown = $this->call('GET', "/definitions/{$hub['id']}", null, $this->a['cookies'])->body['definition'];
        foreach ($shown['ports'] as $p) {
            $this->assertArrayNotHasKey('id', $p);
        }
        $other = $this->create($this->b['cookies'], ['ports' => [['label' => '別', 'shape' => 'usb-a', 'gender' => 'male', 'standard' => '']]]);
        $this->publishForTest($other['id']);
        $diff = $this->call('GET', "/definitions/{$hub['id']}/diff", null, $this->a['cookies'], ['other' => (string) $other['id']])->body['diff'];
        $this->assertStringNotContainsString('"id"', json_encode($diff['ports'], JSON_THROW_ON_ERROR));
        $this->assertNotEmpty($diff['ports']['added']);
        $this->assertNotEmpty($diff['ports']['missing']);
    }

    public function testQueriesDoNotGrowWithItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $defs = [];
        for ($i = 0; $i < 30; $i++) {
            $defs[] = $this->insertDefinition($this->a['id'], ['name' => "機器 $i"]);
        }
        $port = $this->pdo->prepare("INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, position) VALUES (?, ?, 'p', 'usb-a', 'male', '', ?)");
        foreach ($defs as $d) {
            for ($k = 0; $k < 4; $k++) {
                $port->execute([$d, bin2hex(random_bytes(8)), $k]);
            }
        }
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)'
        );
        for ($i = 0; $i < Items::MAX_PER_PLACE; $i++) {
            $st->execute([$place['id'], $defs[$i % 30], '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        // 実物を 2 個ずつ、最初のポートどうしでつなぐ（結線 150 本）
        $itemIds = $this->pdo->query('SELECT id, definition_id FROM items ORDER BY id')->fetchAll(\PDO::FETCH_NUM);
        $firstPort = $this->pdo->prepare('SELECT id FROM definition_ports WHERE definition_id = ? ORDER BY position, id LIMIT 1');
        $conn = $this->pdo->prepare(
            'INSERT INTO connections (place_id, a_item_id, a_port_id, b_item_id, b_port_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for ($i = 0; $i < count($itemIds); $i += 2) {
            $ends = [];
            foreach ([$itemIds[$i], $itemIds[$i + 1]] as [$itemId, $defId]) {
                $firstPort->execute([$defId]);
                $ends[] = (int) $itemId;
                $ends[] = (int) $firstPort->fetchColumn();
            }
            $conn->execute([$place['id'], ...$ends, '2026-01-01 00:00:00']);
        }
        // すべての実物を、「全体」ともう 1 枚の図に載せる（図に載っている行 600 個）
        $second = $this->diagram($place['id'], 'もう 1 枚');
        foreach ([$this->wholeOf($place['id']), $second] as $d) {
            $this->pdo->prepare('INSERT INTO diagram_items (diagram_id, item_id, x, y) SELECT ?, id, 0, 0 FROM items WHERE place_id = ?')->execute([$d, $place['id']]);
        }
        // 「全体」の図で、すべての結線に線のずれを付ける（線のずれ 150 個）
        $this->pdo->prepare('INSERT INTO diagram_lines (diagram_id, connection_id, dx) SELECT ?, id, 8 FROM connections WHERE place_id = ?')
            ->execute([$this->wholeOf($place['id']), $place['id']]);
        $places = new Places($this->pdo, $this->clock->closure());
        $items = new Items($this->pdo, $this->clock->closure(), $places);
        $rooms = new Rooms($this->pdo, $this->clock->closure(), $places);
        $diagrams = new Diagrams($this->pdo, $this->clock->closure(), $places);
        $graph = new Graph(
            $this->pdo,
            $places,
            $items,
            new Connections($this->pdo, $this->clock->closure(), $places, $items),
            $rooms,
            new Furniture($this->pdo, $this->clock->closure(), $places, $rooms),
            $diagrams,
            new DiagramLines($this->pdo, $places, $diagrams),
        );
        $before = $this->questions();
        $result = $graph->load($place['id'], $this->a['id']);
        $used = $this->questions() - $before - 1;   // questions() 自身の 1 回を除く
        $this->assertNotNull($result);
        $this->assertCount(300, $result['items']);
        $this->assertCount(30, $result['definitions']);
        $this->assertSame(4, count($result['definitions'][0]['ports']));
        $this->assertCount(150, $result['connections']);
        $this->assertCount(2, $result['diagrams']);
        $this->assertCount(600, $result['diagram_items']);
        $this->assertCount(150, $result['diagram_lines']);
        // 区切り 7 で、図と、図に載っている行の 2 回が増えた。区切り 12 の直しで、線のずれの 1 回が増えた
        $this->assertLessThanOrEqual(12, $used, "問い合わせ $used 回");
        $this->assertNull($graph->load($place['id'], $this->b['id']));
    }

    private function questions(): int
    {
        return (int) $this->pdo->query("SHOW SESSION STATUS LIKE 'Questions'")->fetch(\PDO::FETCH_NUM)[1];
    }
}
