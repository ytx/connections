<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Rooms;

final class RoomEndpointTest extends PlaceCase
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

    /** @return list<array<string,mixed>> */
    private function roomRows(): array
    {
        return $this->pdo->query('SELECT * FROM rooms ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function testCreateAppearsInGraph(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/rooms", ['name' => ' 書斎 ', 'width_cm' => 400, 'depth_cm' => 300], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $room = $res->body['room'];
        $this->assertSame(['id', 'name', 'width_cm', 'depth_cm'], array_keys($room));
        $this->assertIsInt($room['id']);
        $this->assertSame(['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 300], array_slice($room, 1));
        $second = $this->room($this->a['cookies'], $place['id'], ['name' => '居間', 'width_cm' => 50, 'depth_cm' => 5000]);

        $graph = $this->graph($this->a['cookies'], $place['id']);
        // 作った順
        $this->assertSame([$room, $second], $graph['rooms']);
        $this->assertSame([], $graph['furniture']);
        // 時刻は、注入した時計から
        $this->assertSame('2026-01-01 00:00:00', $this->roomRows()[0]['created_at']);
    }

    public function testUpdate(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $this->clock->advance(86400);
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '寝室', 'width_cm' => 360, 'depth_cm' => 270], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['room' => ['id' => $room['id'], 'name' => '寝室', 'width_cm' => 360, 'depth_cm' => 270]], $res->body);
        $this->assertSame([$res->body['room']], $this->graph($this->a['cookies'], $place['id'])['rooms']);
        $this->assertSame('2026-01-02 00:00:00', $this->roomRows()[0]['updated_at']);
        // 同じ内容でもう一度送っても 200
        $again = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '寝室', 'width_cm' => 360, 'depth_cm' => 270], $this->a['cookies']);
        $this->assertSame(200, $again->status);
    }

    public function testShrinkingPastFurnitureIsRejected(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        // 机は (50, 50)、120 × 60。右端は 170、下端は 110
        $this->furniture($this->a['cookies'], $room['id']);
        $before = $this->roomRows();
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 169, 'depth_cm' => 300], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['width_cm' => '中のものが、はみ出します'], $res->body['error']['fields']);
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 109], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['depth_cm' => '中のものが、はみ出します'], $res->body['error']['fields']);
        $this->assertSame($before, $this->roomRows());
        // ちょうど収まる大きさは通る
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 170, 'depth_cm' => 110], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([170, 110], [$res->body['room']['width_cm'], $res->body['room']['depth_cm']]);
    }

    public function testShrinkingPastItemCenterIsRejected(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->placeItem($this->a['cookies'], $item['id'], $room['id'], ['x_cm' => 200, 'y_cm' => 150]);
        $before = $this->roomRows();
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 199, 'depth_cm' => 300], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['width_cm' => '中のものが、はみ出します'], $res->body['error']['fields']);
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 149], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['depth_cm' => '中のものが、はみ出します'], $res->body['error']['fields']);
        $this->assertSame($before, $this->roomRows());
        // 中心がちょうど壁の上になる大きさは通る
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 200, 'depth_cm' => 150], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
    }

    public function testShrinkingChecksOnlyItsOwnItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $other = $this->room($this->a['cookies'], $place['id'], ['name' => '居間', 'width_cm' => 1000]);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->placeItem($this->a['cookies'], $item['id'], $other['id'], ['x_cm' => 900]);
        // 置いていない実物の古い値（部屋が無いのに位置がある）も見ない
        $loose = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->pdo->prepare('UPDATE items SET plan_x_cm = 4000, plan_y_cm = 4000 WHERE id = ?')->execute([$loose['id']]);
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 50, 'depth_cm' => 50], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
    }

    public function testDeletingRoomUnplacesItemsAndHidesOldPlan(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->placeItem($this->a['cookies'], $item['id'], $room['id'], ['x_cm' => 120, 'y_cm' => 80, 'rotation' => 90, 'height_cm' => 72.5]);
        $this->assertSame(200, $this->call('DELETE', "/rooms/{$room['id']}", null, $this->a['cookies'])->status);
        $row = $this->pdo->query('SELECT room_id FROM items')->fetch(\PDO::FETCH_ASSOC);
        $this->assertNull($row['room_id']);
        $got = $this->graph($this->a['cookies'], $place['id'])['items'][0];
        $this->assertSame(
            ['room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null],
            array_intersect_key($got, array_flip(['room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'])),
        );
    }

    public function testShrinkingChecksOnlyItsOwnFurniture(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $other = $this->room($this->a['cookies'], $place['id'], ['name' => '居間', 'width_cm' => 1000]);
        $this->furniture($this->a['cookies'], $other['id'], ['x_cm' => 800]);
        $res = $this->call('PUT', "/rooms/{$room['id']}", ['name' => '書斎', 'width_cm' => 50, 'depth_cm' => 50], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
    }

    public function testDelete(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $keep = $this->room($this->a['cookies'], $place['id'], ['name' => '居間']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->pdo->prepare('UPDATE items SET room_id = ?, plan_x_cm = 10, plan_y_cm = 20 WHERE id = ?')->execute([$room['id'], $item['id']]);
        $now = '2026-01-01 00:00:00';
        $this->pdo->prepare("INSERT INTO furniture (room_id, name, x_cm, y_cm, width_cm, depth_cm, created_at, updated_at) VALUES (?, '机', 0, 0, 120, 60, ?, ?)")
            ->execute([$room['id'], $now, $now]);

        $res = $this->call('DELETE', "/rooms/{$room['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$keep], $graph['rooms']);
        $this->assertSame(0, $this->rows('furniture'));
        // 実物は残り、「置いていない」に戻る
        $this->assertCount(1, $graph['items']);
        $this->assertNull($graph['items'][0]['room_id']);
        // もう一度消すと 404
        $this->assertError($this->call('DELETE', "/rooms/{$room['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testNeedsLogin(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $body = ['name' => '寝室', 'width_cm' => 360, 'depth_cm' => 270];
        $this->assertError($this->call('POST', "/places/{$place['id']}/rooms", $body), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', "/rooms/{$room['id']}", $body), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', "/rooms/{$room['id']}"), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, $this->rows('rooms'));
    }

    public function testOthersAreNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $before = $this->roomRows();
        $body = ['name' => '寝室', 'width_cm' => 360, 'depth_cm' => 270];
        $this->assertError($this->call('POST', "/places/{$place['id']}/rooms", $body, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/rooms/{$room['id']}", $body, $this->b['cookies']), 404, 'NOT_FOUND');
        // 誤った本文でも、ほかの人の部屋は 404（422 で、あることを教えない）
        $this->assertError($this->call('PUT', "/rooms/{$room['id']}", ['name' => ''], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/rooms/{$room['id']}", null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->roomRows());
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('PUT', "/rooms/$id", $body, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/rooms/$id", null, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('POST', "/places/$id/rooms", $body, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame($before, $this->roomRows());
    }

    public function testTooMany(): void
    {
        $this->assertSame(20, Rooms::MAX_PER_PLACE);
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        for ($i = 0; $i < Rooms::MAX_PER_PLACE; $i++) {
            $this->room($this->a['cookies'], $place['id'], ['name' => "部屋 $i"]);
        }
        $res = $this->call('POST', "/places/{$place['id']}/rooms", ['name' => '21 個目', 'width_cm' => 400, 'depth_cm' => 300], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所の部屋は 20 個までです', $res->body['error']['message']);
        $this->assertSame(20, $this->rows('rooms'));
        // 上限は場所ごと
        $this->room($this->a['cookies'], $other['id']);
    }

    /** @return array<string, array{0:array<string,mixed>, 1:string}> 本文と、誤りの欄 */
    public static function invalidBodies(): array
    {
        return [
            '名前が空' => [['name' => '　', 'width_cm' => 400, 'depth_cm' => 300], 'name'],
            '名前が長い' => [['name' => str_repeat('あ', 61), 'width_cm' => 400, 'depth_cm' => 300], 'name'],
            '幅が 49' => [['name' => '書斎', 'width_cm' => 49, 'depth_cm' => 300], 'width_cm'],
            '奥行きが 5001' => [['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 5001], 'depth_cm'],
            '幅が小数' => [['name' => '書斎', 'width_cm' => 400.5, 'depth_cm' => 300], 'width_cm'],
            '幅が文字列' => [['name' => '書斎', 'width_cm' => '400', 'depth_cm' => 300], 'width_cm'],
            '名前が無い' => [['width_cm' => 400, 'depth_cm' => 300], 'name'],
            '奥行きが無い' => [['name' => '書斎', 'width_cm' => 400], 'depth_cm'],
            '余計なキー' => [['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 300, 'height_cm' => 240], 'body'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidBodies')]
    public function testInvalidCreate(array $body, string $field): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/rooms", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame(0, $this->rows('rooms'));
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidBodies')]
    public function testInvalidUpdate(array $body, string $field): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $before = $this->roomRows();
        $res = $this->call('PUT', "/rooms/{$room['id']}", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->roomRows());
    }

    public function testErrorMessages(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/rooms", ['name' => '', 'width_cm' => 49, 'depth_cm' => null, 'x' => 1], $this->a['cookies']);
        $this->assertSame([
            'name' => '名前を入れてください',
            'width_cm' => '50 から 5000 の整数（cm）で入れてください',
            'depth_cm' => '50 から 5000 の整数（cm）で入れてください',
            'body' => '知らない項目があります',
        ], $res->body['error']['fields']);
    }

    public function testGraphItemsHavePlanKeys(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $def = $this->create($this->a['cookies']);
        $loose = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $placed = $this->item($this->a['cookies'], $place['id'], $def['id']);
        $this->pdo->prepare('UPDATE items SET room_id = ?, plan_x_cm = 120, plan_y_cm = 80, rotation = 270, height_cm = 72.5 WHERE id = ?')
            ->execute([$room['id'], $placed['id']]);

        $items = array_column($this->graph($this->a['cookies'], $place['id'])['items'], null, 'id');
        $this->assertSame(
            ['room_id' => null, 'plan_x_cm' => null, 'plan_y_cm' => null, 'rotation' => 0, 'height_cm' => null],
            array_intersect_key($items[$loose['id']], array_flip(['room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'])),
        );
        $this->assertSame(
            ['room_id' => $room['id'], 'plan_x_cm' => 120, 'plan_y_cm' => 80, 'rotation' => 270, 'height_cm' => 72.5],
            array_intersect_key($items[$placed['id']], array_flip(['room_id', 'plan_x_cm', 'plan_y_cm', 'rotation', 'height_cm'])),
        );
        // 応答の JSON でも、高さは 72.5 のまま（serialize_precision に頼らない）
        $res = $this->call('GET', "/places/{$place['id']}/graph", null, $this->a['cookies']);
        $this->assertStringContainsString('"height_cm":72.5', $res->encode()[1]);
    }

    public function testGraphDefinitionsHaveSizes(): void
    {
        $place = $this->place($this->a['cookies']);
        $sized = $this->create($this->a['cookies'], ['width_cm' => 12.3, 'depth_cm' => 4, 'height_cm' => 2.5]);
        $bare = $this->create($this->a['cookies'], ['name' => '大きさなし', 'width_cm' => null, 'depth_cm' => null, 'height_cm' => null]);
        $this->item($this->a['cookies'], $place['id'], $sized['id']);
        $this->item($this->a['cookies'], $place['id'], $bare['id']);

        $defs = array_column($this->graph($this->a['cookies'], $place['id'])['definitions'], null, 'id');
        $this->assertSame([12.3, 4.0, 2.5], [$defs[$sized['id']]['width_cm'], $defs[$sized['id']]['depth_cm'], $defs[$sized['id']]['height_cm']]);
        $this->assertSame([null, null, null], [$defs[$bare['id']]['width_cm'], $defs[$bare['id']]['depth_cm'], $defs[$bare['id']]['height_cm']]);
        $res = $this->call('GET', "/places/{$place['id']}/graph", null, $this->a['cookies']);
        $this->assertStringContainsString('"width_cm":12.3,', $res->encode()[1]);
    }
}
