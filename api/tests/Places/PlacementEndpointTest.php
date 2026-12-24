<?php
declare(strict_types=1);

namespace Tests\Places;

/** 実物を部屋に置く・置き直す・外す（PUT /items/{id}/placement） */
final class PlacementEndpointTest extends PlaceCase
{
    private const PLAN_KEYS = ['room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'];
    private const ROOM_MESSAGE = 'この場所の部屋を選んでください';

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

    /** @return array{0:array<string,mixed>, 1:array<string,mixed>, 2:array<string,mixed>} a の場所、部屋（400 × 300）、実物（機器） */
    private function fixture(): array
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        return [$place, $room, $item];
    }

    /** @param array<string,mixed> $item @return array<string,mixed> */
    private static function plan(array $item): array
    {
        return array_intersect_key($item, array_flip(self::PLAN_KEYS));
    }

    /** @return array<string,mixed> graph の実物 */
    private function graphItem(int $placeId, int $itemId): array
    {
        $items = array_column($this->graph($this->a['cookies'], $placeId)['items'], null, 'id');
        return $items[$itemId];
    }

    /** @return list<array<string,mixed>> */
    private function itemRows(): array
    {
        return $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function testPlaceShowsInGraph(): void
    {
        [$place, $room, $item] = $this->fixture();
        $res = $this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => $room['id'], 'x_cm' => 120, 'y_cm' => 80, 'rotation' => 90, 'height_cm' => 72.5], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['item'], array_keys($res->body));
        $this->assertSame(['room_id' => $room['id'], 'plan_x_cm' => 120, 'plan_y_cm' => 80, 'rotation' => 90, 'height_cm' => 72.5], self::plan($res->body['item']));
        // graph の実物と同じ形
        $this->assertSame($this->graphItem($place['id'], $item['id']), $res->body['item']);
        // 高さは 72.5 のまま
        $this->assertStringContainsString('"height_cm":72.5', $res->encode()[1]);
        $graph = $this->call('GET', "/places/{$place['id']}/graph", null, $this->a['cookies']);
        $this->assertStringContainsString('"height_cm":72.5', $graph->encode()[1]);
    }

    public function testMoveToAnotherRoomAndRemove(): void
    {
        [$place, $room, $item] = $this->fixture();
        $other = $this->room($this->a['cookies'], $place['id'], ['name' => '居間']);
        $this->placeItem($this->a['cookies'], $item['id'], $room['id'], ['rotation' => 180, 'height_cm' => 30]);
        $moved = $this->placeItem($this->a['cookies'], $item['id'], $other['id'], ['x_cm' => 10, 'y_cm' => 20]);
        $this->assertSame(['room_id' => $other['id'], 'plan_x_cm' => 10, 'plan_y_cm' => 20, 'rotation' => 0, 'height_cm' => null], self::plan($moved));

        $this->placeItem($this->a['cookies'], $item['id'], $other['id'], ['rotation' => 270, 'height_cm' => 100]);
        $res = $this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => null], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $expected = ['room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null];
        $this->assertSame($expected, self::plan($res->body['item']));
        $this->assertSame($expected, self::plan($this->graphItem($place['id'], $item['id'])));
        // DB でも、位置と高さが消える
        $row = $this->itemRows()[0];
        $this->assertSame([null, null, null, 0, null], [$row['room_id'], $row['plan_x_cm'], $row['plan_y_cm'], (int) $row['rotation'], $row['height_cm']]);
        // 置いていない実物を外しても 200
        $again = $this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => null], $this->a['cookies']);
        $this->assertSame(200, $again->status);
    }

    public function testPlacingDoesNotChangeUpdatedAt(): void
    {
        [, $room, $item] = $this->fixture();
        $before = $this->itemRows()[0]['updated_at'];
        $this->clock->advance(86400);
        $this->placeItem($this->a['cookies'], $item['id'], $room['id']);
        $this->assertSame($before, $this->itemRows()[0]['updated_at']);
    }

    public function testCableCannotBePlaced(): void
    {
        [$place, $room] = $this->fixture();
        $cable = $this->definitionWith($this->a['cookies'], 'cable', [['usb-c', 'male'], ['usb-c', 'male']], 'ケーブル');
        $c = $this->item($this->a['cookies'], $place['id'], $cable['id']);
        $before = $this->itemRows();
        $res = $this->call('PUT', "/items/{$c['id']}/placement", ['room_id' => $room['id'], 'x_cm' => 100, 'y_cm' => 100, 'rotation' => 0, 'height_cm' => null], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['room_id' => 'ケーブルは置けません'], $res->body['error']['fields']);
        $this->assertSame($before, $this->itemRows());
    }

    public function testAdapterCanBePlaced(): void
    {
        [$place, $room] = $this->fixture();
        $adapter = $this->definitionWith($this->a['cookies'], 'adapter', [['usb-c', 'male'], ['usb-a', 'female']], '変換');
        $ad = $this->item($this->a['cookies'], $place['id'], $adapter['id']);
        $placed = $this->placeItem($this->a['cookies'], $ad['id'], $room['id']);
        $this->assertSame($room['id'], $placed['room_id']);
    }

    public function testOthersItemIsNotFound(): void
    {
        [, $room, $item] = $this->fixture();
        $before = $this->itemRows();
        $body = ['room_id' => $room['id'], 'x_cm' => 100, 'y_cm' => 100, 'rotation' => 0, 'height_cm' => null];
        $this->assertError($this->call('PUT', "/items/{$item['id']}/placement", $body, $this->b['cookies']), 404, 'NOT_FOUND');
        // 誤った本文でも、ほかの人の実物は 404（422 で、あることを教えない）
        $this->assertError($this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => 'x'], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => null], $this->b['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '999999'] as $id) {
            $this->assertError($this->call('PUT', "/items/$id/placement", $body, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertError($this->call('PUT', "/items/{$item['id']}/placement", $body), 401, 'UNAUTHENTICATED');
        $this->assertSame($before, $this->itemRows());
    }

    public function testRoomOfAnotherPlaceOrPersonIsTheSame422(): void
    {
        [, , $item] = $this->fixture();
        $otherPlace = $this->place($this->a['cookies'], '実家');
        $mineElsewhere = $this->room($this->a['cookies'], $otherPlace['id']);
        $bPlace = $this->place($this->b['cookies']);
        $bRoom = $this->room($this->b['cookies'], $bPlace['id']);
        $before = $this->itemRows();
        $bodies = [];
        foreach ([$mineElsewhere['id'], $bRoom['id'], 999999] as $roomId) {
            $res = $this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => $roomId, 'x_cm' => 100, 'y_cm' => 100, 'rotation' => 0, 'height_cm' => null], $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $bodies[] = $res->body;
        }
        // 自分の別の場所の部屋、ほかの人の部屋、無い部屋は、同じ応答（見分けがつかない）
        $this->assertSame(['room_id' => self::ROOM_MESSAGE], $bodies[0]['error']['fields']);
        $this->assertSame($bodies[0], $bodies[1]);
        $this->assertSame($bodies[0], $bodies[2]);
        $this->assertSame($before, $this->itemRows());
    }

    public function testCenterOnTheWallsFits(): void
    {
        [, $room, $item] = $this->fixture();
        $this->assertSame([0, 0], array_values(array_slice(self::plan($this->placeItem($this->a['cookies'], $item['id'], $room['id'], ['x_cm' => 0, 'y_cm' => 0])), 1, 2)));
        $this->assertSame([400, 300], array_values(array_slice(self::plan($this->placeItem($this->a['cookies'], $item['id'], $room['id'], ['x_cm' => 400, 'y_cm' => 300])), 1, 2)));
    }

    /** @return array<string, array{0:int, 1:int, 2:string}> 部屋（400 × 300）の外の中心と、誤りの欄 */
    public static function outside(): array
    {
        return [
            '幅 + 1' => [401, 0, 'x_cm'],
            '奥行き + 1（下だけ）' => [0, 301, 'y_cm'],
            '右にも下にも' => [401, 301, 'x_cm'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('outside')]
    public function testCenterOutsideIsRejected(int $x, int $y, string $field): void
    {
        [, $room, $item] = $this->fixture();
        $before = $this->itemRows();
        $res = $this->call('PUT', "/items/{$item['id']}/placement", ['room_id' => $room['id'], 'x_cm' => $x, 'y_cm' => $y, 'rotation' => 0, 'height_cm' => null], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field => '部屋の外に出ます'], $res->body['error']['fields']);
        $this->assertSame($before, $this->itemRows());
    }

    /** @return array<string, array{0:array<string,mixed>, 1:string}> 本文と、誤りの欄 */
    public static function invalidBodies(): array
    {
        $ok = ['room_id' => 0, 'x_cm' => 100, 'y_cm' => 100, 'rotation' => 0, 'height_cm' => null];
        return [
            '部屋の id が無い' => [array_diff_key($ok, ['room_id' => 0]), 'room_id'],
            '高さが無い' => [array_diff_key($ok, ['height_cm' => 0]), 'height_cm'],
            '向きが無い' => [array_diff_key($ok, ['rotation' => 0]), 'rotation'],
            '余計なキー' => [$ok + ['furniture_id' => 1], 'body'],
            '外すのに余計なキー' => [['room_id' => null, 'x_cm' => 100], 'body'],
            '向きが 45' => [['rotation' => 45] + $ok, 'rotation'],
            '高さが 500.1' => [['height_cm' => 500.1] + $ok, 'height_cm'],
            'x が小数' => [['x_cm' => 100.5] + $ok, 'x_cm'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidBodies')]
    public function testInvalidBody(array $body, string $field): void
    {
        [, $room, $item] = $this->fixture();
        if (($body['room_id'] ?? null) === 0) {
            $body['room_id'] = $room['id'];
        }
        $before = $this->itemRows();
        $res = $this->call('PUT', "/items/{$item['id']}/placement", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->itemRows());
    }

    public function testDeletingPlacedItemRemovesRow(): void
    {
        [$place, $room, $item] = $this->fixture();
        $this->placeItem($this->a['cookies'], $item['id'], $room['id']);
        $res = $this->call('DELETE', "/items/{$item['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame([], $this->graph($this->a['cookies'], $place['id'])['items']);
        $this->assertSame(1, $this->rows('rooms'));
    }

    public function testConnectionsDoNotChange(): void
    {
        [$place, $room] = $this->fixture();
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->item($this->a['cookies'], $place['id'], $stick['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $stick['ports'][0]])->status);
        $connections = $this->graph($this->a['cookies'], $place['id'])['connections'];
        $this->assertCount(1, $connections);

        $this->placeItem($this->a['cookies'], $t['id'], $room['id']);
        $this->assertSame($connections, $this->graph($this->a['cookies'], $place['id'])['connections']);
        $this->assertSame(200, $this->call('PUT', "/items/{$t['id']}/placement", ['room_id' => null], $this->a['cookies'])->status);
        $this->assertSame($connections, $this->graph($this->a['cookies'], $place['id'])['connections']);
    }

    public function testItemApiResponsesHideStalePlanWhenNotInRoom(): void
    {
        [$place, , $item] = $this->fixture();
        // 古い値が残った行（部屋が無いのに位置と高さがある）
        $this->pdo->prepare('UPDATE items SET plan_x_cm = 5, plan_y_cm = 6, rotation = 90, height_cm = 10 WHERE id = ?')->execute([$item['id']]);
        $expected = ['room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null];
        $this->assertSame($expected, self::plan($this->graphItem($place['id'], $item['id'])));
        $res = $this->call('PUT', "/items/{$item['id']}", ['name' => '名前', 'cable_length_cm' => null], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($expected, self::plan($res->body['item']));
    }
}
