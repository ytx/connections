<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Furniture;
use App\Places\RoomInput;

final class FurnitureEndpointTest extends PlaceCase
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
    private function furnitureRows(): array
    {
        return $this->pdo->query('SELECT * FROM furniture ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** @return array{0:array<string,mixed>, 1:array<string,mixed>} 場所と、部屋（400 × 300） */
    private function roomOfA(): array
    {
        $place = $this->place($this->a['cookies']);
        return [$place, $this->room($this->a['cookies'], $place['id'])];
    }

    public function testCreateAppearsInGraph(): void
    {
        $this->assertSame(5, RoomInput::MIN_FURNITURE);
        [$place, $room] = $this->roomOfA();
        $other = $this->room($this->a['cookies'], $place['id'], ['name' => '居間']);
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => ' 机 ', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 120, 'depth_cm' => 60], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $desk = $res->body['furniture'];
        $this->assertSame(['id', 'room_id', 'name', 'x_cm', 'y_cm', 'width_cm', 'depth_cm'], array_keys($desk));
        $this->assertIsInt($desk['id']);
        $this->assertSame(['room_id' => $room['id'], 'name' => '机', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 120, 'depth_cm' => 60], array_slice($desk, 1));
        $sofa = $this->furniture($this->a['cookies'], $other['id'], ['name' => 'ソファ']);
        $shelf = $this->furniture($this->a['cookies'], $room['id'], ['name' => '棚', 'x_cm' => 0, 'y_cm' => 0, 'width_cm' => 5, 'depth_cm' => 5]);
        // ほかの場所の家具は入らない
        $elsewhere = $this->place($this->a['cookies'], '実家');
        $this->furniture($this->a['cookies'], $this->room($this->a['cookies'], $elsewhere['id'])['id']);

        // 場所の全部の部屋の家具が、id の順に
        $this->assertSame([$desk, $sofa, $shelf], $this->graph($this->a['cookies'], $place['id'])['furniture']);
        $this->assertSame('2026-01-01 00:00:00', $this->furnitureRows()[0]['created_at']);
    }

    public function testUpdate(): void
    {
        [$place, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $this->clock->advance(86400);
        $res = $this->call('PUT', "/furniture/{$desk['id']}", ['name' => '作業机', 'width_cm' => 150, 'depth_cm' => 70], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        // 位置は変わらない
        $this->assertSame(['furniture' => ['id' => $desk['id'], 'room_id' => $room['id'], 'name' => '作業机', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 150, 'depth_cm' => 70]], $res->body);
        $this->assertSame([$res->body['furniture']], $this->graph($this->a['cookies'], $place['id'])['furniture']);
        $this->assertSame('2026-01-02 00:00:00', $this->furnitureRows()[0]['updated_at']);
        // 同じ内容でもう一度送っても 200
        $again = $this->call('PUT', "/furniture/{$desk['id']}", ['name' => '作業机', 'width_cm' => 150, 'depth_cm' => 70], $this->a['cookies']);
        $this->assertSame(200, $again->status);
    }

    public function testDelete(): void
    {
        [$place, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $keep = $this->furniture($this->a['cookies'], $room['id'], ['name' => '棚']);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $place['id'], $def['id']);
        // 机の上に置いた実物
        $this->pdo->prepare('UPDATE items SET room_id = ?, plan_x_cm = 100, plan_y_cm = 80 WHERE id = ?')->execute([$room['id'], $item['id']]);

        $res = $this->call('DELETE', "/furniture/{$desk['id']}", null, $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$keep], $graph['furniture']);
        // 実物は動かない
        $this->assertSame([$room['id'], 100, 80], [$graph['items'][0]['room_id'], $graph['items'][0]['plan_x_cm'], $graph['items'][0]['plan_y_cm']]);
        $this->assertError($this->call('DELETE', "/furniture/{$desk['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testDeletingRoomRemovesFurniture(): void
    {
        [$place, $room] = $this->roomOfA();
        $this->furniture($this->a['cookies'], $room['id']);
        $this->assertSame(200, $this->call('DELETE', "/rooms/{$room['id']}", null, $this->a['cookies'])->status);
        $this->assertSame([], $this->graph($this->a['cookies'], $place['id'])['furniture']);
        $this->assertSame(0, $this->rows('furniture'));
    }

    public function testNeedsLogin(): void
    {
        [, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $this->assertError($this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => '棚', 'x_cm' => 0, 'y_cm' => 0, 'width_cm' => 50, 'depth_cm' => 30]), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', "/furniture/{$desk['id']}", ['name' => '棚', 'width_cm' => 50, 'depth_cm' => 30]), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', "/furniture/{$desk['id']}"), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, $this->rows('furniture'));
    }

    public function testOthersAreNotFound(): void
    {
        [, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $before = $this->furnitureRows();
        $create = ['name' => '棚', 'x_cm' => 0, 'y_cm' => 0, 'width_cm' => 50, 'depth_cm' => 30];
        $update = ['name' => '棚', 'width_cm' => 50, 'depth_cm' => 30];
        $this->assertError($this->call('POST', "/rooms/{$room['id']}/furniture", $create, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/furniture/{$desk['id']}", $update, $this->b['cookies']), 404, 'NOT_FOUND');
        // 誤った本文でも、ほかの人の部屋・家具は 404（422 で、あることを教えない）
        $this->assertError($this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => ''], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/furniture/{$desk['id']}", ['name' => '', 'width_cm' => 9999], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/furniture/{$desk['id']}", null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->furnitureRows());
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('POST', "/rooms/$id/furniture", $create, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('PUT', "/furniture/$id", $update, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/furniture/$id", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame($before, $this->furnitureRows());
    }

    public function testTooMany(): void
    {
        $this->assertSame(100, Furniture::MAX_PER_ROOM);
        [$place, $room] = $this->roomOfA();
        $other = $this->room($this->a['cookies'], $place['id'], ['name' => '居間']);
        $st = $this->pdo->prepare("INSERT INTO furniture (room_id, name, x_cm, y_cm, width_cm, depth_cm, created_at, updated_at) VALUES (?, ?, 0, 0, 10, 10, '2026-01-01 00:00:00', '2026-01-01 00:00:00')");
        for ($i = 0; $i < Furniture::MAX_PER_ROOM - 1; $i++) {
            $st->execute([$room['id'], "家具 $i"]);
        }
        // 100 個目までは置ける
        $this->furniture($this->a['cookies'], $room['id']);
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => '101 個目', 'x_cm' => 0, 'y_cm' => 0, 'width_cm' => 10, 'depth_cm' => 10], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの部屋の家具は 100 個までです', $res->body['error']['message']);
        $this->assertSame(100, $this->rows('furniture'));
        // 上限は部屋ごと
        $this->furniture($this->a['cookies'], $other['id']);
    }

    /** @return array<string, array{0:array<string,mixed>, 1:string}> 部屋（400 × 300）に置く本文と、誤りの欄 */
    public static function invalidCreates(): array
    {
        $ok = ['name' => '机', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 120, 'depth_cm' => 60];
        return [
            'x が負' => [['x_cm' => -1] + $ok, 'x_cm'],
            'y が負' => [['y_cm' => -1] + $ok, 'y_cm'],
            '右端が部屋の幅を 1 cm 超える' => [['x_cm' => 281] + $ok, 'x_cm'],
            '下端が部屋の奥行きを 1 cm 超える（下だけ）' => [['y_cm' => 241] + $ok, 'y_cm'],
            '幅が部屋より広い' => [['x_cm' => 0, 'width_cm' => 401] + $ok, 'x_cm'],
            '奥行きが部屋より深い（下だけ）' => [['y_cm' => 0, 'depth_cm' => 301] + $ok, 'y_cm'],
            '右にも下にもはみ出す' => [['x_cm' => 281, 'y_cm' => 241] + $ok, 'x_cm'],
            '幅が 4' => [['width_cm' => 4] + $ok, 'width_cm'],
            '奥行きが 4' => [['depth_cm' => 4] + $ok, 'depth_cm'],
            '幅が小数' => [['width_cm' => 120.5] + $ok, 'width_cm'],
            'x が小数' => [['x_cm' => 50.5] + $ok, 'x_cm'],
            'x が文字列' => [['x_cm' => '50'] + $ok, 'x_cm'],
            'y が無い' => [array_diff_key($ok, ['y_cm' => 0]), 'y_cm'],
            '名前が空' => [['name' => '　'] + $ok, 'name'],
            '名前が長い' => [['name' => str_repeat('あ', 61)] + $ok, 'name'],
            '余計なキー' => [$ok + ['height_cm' => 70], 'body'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidCreates')]
    public function testInvalidCreate(array $body, string $field): void
    {
        [, $room] = $this->roomOfA();
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame(0, $this->rows('furniture'));
    }

    public function testTouchingWallsFits(): void
    {
        [, $room] = $this->roomOfA();
        // x + w == 部屋の幅、y + d == 部屋の奥行き
        $corner = $this->furniture($this->a['cookies'], $room['id'], ['x_cm' => 280, 'y_cm' => 240, 'width_cm' => 120, 'depth_cm' => 60]);
        $this->assertSame([280, 240], [$corner['x_cm'], $corner['y_cm']]);
        $whole = $this->furniture($this->a['cookies'], $room['id'], ['x_cm' => 0, 'y_cm' => 0, 'width_cm' => 400, 'depth_cm' => 300]);
        $this->assertSame([400, 300], [$whole['width_cm'], $whole['depth_cm']]);
    }

    public function testErrorMessages(): void
    {
        [, $room] = $this->roomOfA();
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => '', 'x_cm' => -1, 'y_cm' => null, 'width_cm' => 4, 'depth_cm' => 5001, 'z' => 1], $this->a['cookies']);
        $this->assertSame([
            'name' => '名前を入れてください',
            'x_cm' => '0 から 5000 の整数（cm）で入れてください',
            'y_cm' => '0 から 5000 の整数（cm）で入れてください',
            'width_cm' => '5 から 5000 の整数（cm）で入れてください',
            'depth_cm' => '5 から 5000 の整数（cm）で入れてください',
            'body' => '知らない項目があります',
        ], $res->body['error']['fields']);
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => '机', 'x_cm' => 281, 'y_cm' => 0, 'width_cm' => 120, 'depth_cm' => 60], $this->a['cookies']);
        $this->assertSame(['x_cm' => '部屋の外に出ます'], $res->body['error']['fields']);
        $res = $this->call('POST', "/rooms/{$room['id']}/furniture", ['name' => '机', 'x_cm' => 0, 'y_cm' => 241, 'width_cm' => 120, 'depth_cm' => 60], $this->a['cookies']);
        $this->assertSame(['y_cm' => '部屋の外に出ます'], $res->body['error']['fields']);
    }

    /** @return array<string, array{0:array<string,mixed>, 1:string}> 机（(50, 50)、120 × 60）を変える本文と、誤りの欄 */
    public static function invalidUpdates(): array
    {
        return [
            '右へ広げてはみ出す' => [['name' => '机', 'width_cm' => 351, 'depth_cm' => 60], 'width_cm'],
            '下へ広げてはみ出す' => [['name' => '机', 'width_cm' => 120, 'depth_cm' => 251], 'depth_cm'],
            '幅が 4' => [['name' => '机', 'width_cm' => 4, 'depth_cm' => 60], 'width_cm'],
            '奥行きが小数' => [['name' => '机', 'width_cm' => 120, 'depth_cm' => 60.5], 'depth_cm'],
            '名前が無い' => [['width_cm' => 120, 'depth_cm' => 60], 'name'],
            '幅が無い' => [['name' => '机', 'depth_cm' => 60], 'width_cm'],
            '位置は変えられない' => [['name' => '机', 'x_cm' => 0, 'width_cm' => 120, 'depth_cm' => 60], 'body'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidUpdates')]
    public function testInvalidUpdate(array $body, string $field): void
    {
        [, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $before = $this->furnitureRows();
        $res = $this->call('PUT', "/furniture/{$desk['id']}", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->furnitureRows());
    }

    public function testWidenToWallFits(): void
    {
        [, $room] = $this->roomOfA();
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $res = $this->call('PUT', "/furniture/{$desk['id']}", ['name' => '机', 'width_cm' => 350, 'depth_cm' => 250], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $res = $this->call('PUT', "/furniture/{$desk['id']}", ['name' => '机', 'width_cm' => 351, 'depth_cm' => 60], $this->a['cookies']);
        $this->assertSame(['width_cm' => '部屋の外に出ます'], $res->body['error']['fields']);
    }

    public function testFits(): void
    {
        $this->assertTrue(Furniture::fits(0, 0, 400, 300, 400, 300));
        $this->assertTrue(Furniture::fits(280, 240, 120, 60, 400, 300));
        $this->assertFalse(Furniture::fits(-1, 0, 10, 10, 400, 300));
        $this->assertFalse(Furniture::fits(0, -1, 10, 10, 400, 300));
        $this->assertFalse(Furniture::fits(281, 0, 120, 60, 400, 300));
        $this->assertFalse(Furniture::fits(0, 241, 120, 60, 400, 300));
    }
}
