<?php
declare(strict_types=1);

namespace Tests\Places;

/** 部屋の中の位置をまとめて保存する（PUT /rooms/{id}/layout） */
final class RoomLayoutEndpointTest extends PlaceCase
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

    /**
     * a の場所に、部屋（400 × 300）、机（(50, 50)、120 × 60）、置いた実物 2 つ（(100, 100)）、置いていない実物 1 つ
     *
     * @return array{place:array<string,mixed>, room:array<string,mixed>, desk:array<string,mixed>, items:list<array<string,mixed>>, loose:array<string,mixed>}
     */
    private function fixture(): array
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $desk = $this->furniture($this->a['cookies'], $room['id']);
        $def = $this->create($this->a['cookies']);
        $items = [];
        for ($i = 0; $i < 2; $i++) {
            $it = $this->item($this->a['cookies'], $place['id'], $def['id']);
            $items[] = $this->placeItem($this->a['cookies'], $it['id'], $room['id']);
        }
        $loose = $this->item($this->a['cookies'], $place['id'], $def['id']);
        return ['place' => $place, 'room' => $room, 'desk' => $desk, 'items' => $items, 'loose' => $loose];
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM furniture ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    /** @param array<string,mixed> $body */
    private function layout(int $roomId, array $body, ?array $cookies = null): \App\Http\Response
    {
        return $this->call('PUT', "/rooms/$roomId/layout", $body, $cookies ?? $this->a['cookies']);
    }

    public function testMovesFurnitureAndItemsAtOnce(): void
    {
        $f = $this->fixture();
        $this->clock->advance(86400);
        $res = $this->layout($f['room']['id'], [
            'furniture' => [['id' => $f['desk']['id'], 'x_cm' => 280, 'y_cm' => 240]],
            'items' => [
                ['id' => $f['items'][0]['id'], 'x_cm' => 400, 'y_cm' => 300],
                ['id' => $f['items'][1]['id'], 'x_cm' => 0, 'y_cm' => 7],
            ],
        ]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);

        $graph = $this->graph($this->a['cookies'], $f['place']['id']);
        $this->assertSame([280, 240, 120, 60], [$graph['furniture'][0]['x_cm'], $graph['furniture'][0]['y_cm'], $graph['furniture'][0]['width_cm'], $graph['furniture'][0]['depth_cm']]);
        $items = array_column($graph['items'], null, 'id');
        $this->assertSame([400, 300], [$items[$f['items'][0]['id']]['plan_x_cm'], $items[$f['items'][0]['id']]['plan_y_cm']]);
        $this->assertSame([0, 7], [$items[$f['items'][1]['id']]['plan_x_cm'], $items[$f['items'][1]['id']]['plan_y_cm']]);
        $this->assertNull($items[$f['loose']['id']]['room_id']);
        // 向きと高さは変わらない
        $this->assertSame([0, null], [$items[$f['items'][0]['id']]['rotation'], $items[$f['items'][0]['id']]['height_cm']]);
        // 位置は内容ではないので、更新の時刻は変わらない
        $this->assertSame(['2026-01-01 00:00:00'], array_values(array_unique(array_column($this->snapshot()[1], 'updated_at'))));
        $this->assertSame(['2026-01-01 00:00:00'], array_values(array_unique(array_column($this->snapshot()[0], 'updated_at'))));
    }

    public function testOnlySomeRowsMayBeSent(): void
    {
        $f = $this->fixture();
        $res = $this->layout($f['room']['id'], ['furniture' => [], 'items' => [['id' => $f['items'][1]['id'], 'x_cm' => 10, 'y_cm' => 10]]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $items = array_column($this->graph($this->a['cookies'], $f['place']['id'])['items'], null, 'id');
        $this->assertSame(100, $items[$f['items'][0]['id']]['plan_x_cm']);
        $this->assertSame(10, $items[$f['items'][1]['id']]['plan_x_cm']);
    }

    public function testEmptyArraysAreOk(): void
    {
        $f = $this->fixture();
        $before = $this->snapshot();
        $res = $this->layout($f['room']['id'], ['furniture' => [], 'items' => []]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame($before, $this->snapshot());
    }

    /**
     * 正しい行（机と実物 0 を動かす）に、誤った 1 行を混ぜる。どれも 422 で、正しい行も書き換わらない
     *
     * @param \Closure(array<string,mixed> $f, self $t): array{0:list<array<string,int>>, 1:list<array<string,int>>} $bad 足す家具の行と、実物の行
     */
    private function assertRejectedWithoutWrites(\Closure $bad, string $field): void
    {
        $f = $this->fixture();
        [$badFurniture, $badItems] = $bad($f, $this);
        $before = $this->snapshot();
        $res = $this->layout($f['room']['id'], [
            'furniture' => [['id' => $f['desk']['id'], 'x_cm' => 0, 'y_cm' => 0], ...$badFurniture],
            'items' => [['id' => $f['items'][0]['id'], 'x_cm' => 1, 'y_cm' => 1], ...$badItems],
        ]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->snapshot());
    }

    public function testFurnitureOfAnotherRoom(): void
    {
        $this->assertRejectedWithoutWrites(function (array $f): array {
            $other = $this->room($this->a['cookies'], $f['place']['id'], ['name' => '居間']);
            $shelf = $this->furniture($this->a['cookies'], $other['id'], ['name' => '棚']);
            return [[['id' => $shelf['id'], 'x_cm' => 10, 'y_cm' => 10]], []];
        }, 'furniture');
    }

    public function testFurnitureOfAnotherPerson(): void
    {
        $this->assertRejectedWithoutWrites(function (): array {
            $place = $this->place($this->b['cookies']);
            $room = $this->room($this->b['cookies'], $place['id']);
            $shelf = $this->furniture($this->b['cookies'], $room['id'], ['name' => '棚']);
            return [[['id' => $shelf['id'], 'x_cm' => 10, 'y_cm' => 10]], []];
        }, 'furniture');
    }

    public function testItemNotPlaced(): void
    {
        $this->assertRejectedWithoutWrites(static fn (array $f): array => [[], [['id' => $f['loose']['id'], 'x_cm' => 10, 'y_cm' => 10]]], 'items');
    }

    public function testItemInAnotherRoom(): void
    {
        $this->assertRejectedWithoutWrites(function (array $f): array {
            $other = $this->room($this->a['cookies'], $f['place']['id'], ['name' => '居間']);
            $this->placeItem($this->a['cookies'], $f['loose']['id'], $other['id']);
            return [[], [['id' => $f['loose']['id'], 'x_cm' => 10, 'y_cm' => 10]]];
        }, 'items');
    }

    public function testItemOfAnotherPerson(): void
    {
        $this->assertRejectedWithoutWrites(function (): array {
            $place = $this->place($this->b['cookies']);
            $room = $this->room($this->b['cookies'], $place['id']);
            $def = $this->create($this->b['cookies']);
            $it = $this->item($this->b['cookies'], $place['id'], $def['id']);
            $this->placeItem($this->b['cookies'], $it['id'], $room['id']);
            return [[], [['id' => $it['id'], 'x_cm' => 10, 'y_cm' => 10]]];
        }, 'items');
    }

    public function testSameItemTwice(): void
    {
        $this->assertRejectedWithoutWrites(static fn (array $f): array => [[], [['id' => $f['items'][0]['id'], 'x_cm' => 5, 'y_cm' => 5]]], 'items');
    }

    public function testSameFurnitureTwice(): void
    {
        $this->assertRejectedWithoutWrites(static fn (array $f): array => [[['id' => $f['desk']['id'], 'x_cm' => 5, 'y_cm' => 5]], []], 'furniture');
    }

    public function testFurnitureRightEdgePastWall(): void
    {
        // 机は幅 120。x 281 で右端が 401
        $this->assertRejectedWithoutWrites(function (array $f): array {
            $shelf = $this->furniture($this->a['cookies'], $f['room']['id'], ['name' => '棚']);
            return [[['id' => $shelf['id'], 'x_cm' => 281, 'y_cm' => 0]], []];
        }, 'furniture');
    }

    public function testItemCenterOutside(): void
    {
        $this->assertRejectedWithoutWrites(static fn (array $f): array => [[], [['id' => $f['items'][1]['id'], 'x_cm' => 0, 'y_cm' => 301]]], 'items');
    }

    public function testDecimalPosition(): void
    {
        $this->assertRejectedWithoutWrites(static fn (array $f): array => [[], [['id' => $f['items'][1]['id'], 'x_cm' => 10.5, 'y_cm' => 10]]], 'items');
    }

    public function testErrorMessages(): void
    {
        $f = $this->fixture();
        $res = $this->layout($f['room']['id'], ['furniture' => [], 'items' => [['id' => $f['loose']['id'], 'x_cm' => 1, 'y_cm' => 1]]]);
        $this->assertSame(['items' => 'この部屋に置いていない実物があります。読み込み直してください'], $res->body['error']['fields']);
        $res = $this->layout($f['room']['id'], ['furniture' => [['id' => $f['desk']['id'] + 1000, 'x_cm' => 1, 'y_cm' => 1]], 'items' => []]);
        $this->assertSame(['furniture' => 'この部屋に無い家具があります。読み込み直してください'], $res->body['error']['fields']);
        $res = $this->layout($f['room']['id'], ['furniture' => [['id' => $f['desk']['id'], 'x_cm' => 281, 'y_cm' => 1]], 'items' => []]);
        $this->assertSame(['furniture' => '部屋の外に出ます'], $res->body['error']['fields']);
        $res = $this->layout($f['room']['id'], ['furniture' => [], 'items' => [['id' => $f['items'][0]['id'], 'x_cm' => 401, 'y_cm' => 1]]]);
        $this->assertSame(['items' => '部屋の外に出ます'], $res->body['error']['fields']);
    }

    public function testOthersRoomIsNotFound(): void
    {
        $f = $this->fixture();
        $before = $this->snapshot();
        $body = ['furniture' => [['id' => $f['desk']['id'], 'x_cm' => 0, 'y_cm' => 0]], 'items' => []];
        $this->assertError($this->layout($f['room']['id'], $body, $this->b['cookies']), 404, 'NOT_FOUND');
        // 誤った本文でも、ほかの人の部屋は 404
        $this->assertError($this->layout($f['room']['id'], ['x' => 1], $this->b['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '999999'] as $id) {
            $this->assertError($this->call('PUT', "/rooms/$id/layout", $body, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertError($this->call('PUT', "/rooms/{$f['room']['id']}/layout", $body), 401, 'UNAUTHENTICATED');
        $this->assertSame($before, $this->snapshot());
    }

    // ---- 家具を回す（家具の大きさと、実物の向きを、位置と一緒に送る）

    public function testRotateSendsSizesAndRotations(): void
    {
        // 机 (50, 50) 120 × 60 を回すと (80, 20) 60 × 120。上の実物 0 (100, 100) 向き 0 → (120, 70) 向き 90
        $f = $this->fixture();
        $this->clock->advance(86400);
        $res = $this->layout($f['room']['id'], [
            'furniture' => [['id' => $f['desk']['id'], 'x_cm' => 80, 'y_cm' => 20, 'width_cm' => 60, 'depth_cm' => 120]],
            'items' => [['id' => $f['items'][0]['id'], 'x_cm' => 120, 'y_cm' => 70, 'rotation' => 90]],
        ]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);

        $graph = $this->graph($this->a['cookies'], $f['place']['id']);
        $desk = $graph['furniture'][0];
        $this->assertSame([80, 20, 60, 120, '机'], [$desk['x_cm'], $desk['y_cm'], $desk['width_cm'], $desk['depth_cm'], $desk['name']]);
        $items = array_column($graph['items'], null, 'id');
        $this->assertSame([120, 70, 90], [$items[$f['items'][0]['id']]['plan_x_cm'], $items[$f['items'][0]['id']]['plan_y_cm'], $items[$f['items'][0]['id']]['rotation']]);
        // 送らなかった実物は、そのまま
        $this->assertSame([100, 100, 0], [$items[$f['items'][1]['id']]['plan_x_cm'], $items[$f['items'][1]['id']]['plan_y_cm'], $items[$f['items'][1]['id']]['rotation']]);
        // 回すのも、位置の保存と同じく、更新の時刻を変えない
        $this->assertSame(['2026-01-01 00:00:00'], array_values(array_unique(array_column($this->snapshot()[0], 'updated_at'))));
        $this->assertSame(['2026-01-01 00:00:00'], array_values(array_unique(array_column($this->snapshot()[1], 'updated_at'))));
    }

    public function testSizeAndRotationAreOptionalPerRow(): void
    {
        // 大きさを付けた家具と、付けない家具、向きを付けた実物と、付けない実物を、1 回で送れる
        $f = $this->fixture();
        $shelf = $this->furniture($this->a['cookies'], $f['room']['id'], ['name' => '棚', 'x_cm' => 300, 'y_cm' => 200, 'width_cm' => 40, 'depth_cm' => 30]);
        $res = $this->layout($f['room']['id'], [
            'furniture' => [
                ['id' => $f['desk']['id'], 'x_cm' => 80, 'y_cm' => 20, 'width_cm' => 60, 'depth_cm' => 120],
                ['id' => $shelf['id'], 'x_cm' => 310, 'y_cm' => 210],
            ],
            'items' => [
                ['id' => $f['items'][0]['id'], 'x_cm' => 120, 'y_cm' => 70, 'rotation' => 270],
                ['id' => $f['items'][1]['id'], 'x_cm' => 5, 'y_cm' => 5],
            ],
        ]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $graph = $this->graph($this->a['cookies'], $f['place']['id']);
        $furniture = array_column($graph['furniture'], null, 'id');
        $this->assertSame([310, 210, 40, 30], [$furniture[$shelf['id']]['x_cm'], $furniture[$shelf['id']]['y_cm'], $furniture[$shelf['id']]['width_cm'], $furniture[$shelf['id']]['depth_cm']]);
        $this->assertSame([60, 120], [$furniture[$f['desk']['id']]['width_cm'], $furniture[$f['desk']['id']]['depth_cm']]);
        $items = array_column($graph['items'], null, 'id');
        $this->assertSame([270, 0], [$items[$f['items'][0]['id']]['rotation'], $items[$f['items'][1]['id']]['rotation']]);
    }

    /**
     * 回す本文（机を回し、実物 0 を回す）の 1 か所を変えて送る。どれも 422 で、家具も実物も 1 つも変わらない
     *
     * @param \Closure(array<string,mixed> $f): array{furniture:list<array<string,mixed>>, items:list<array<string,mixed>>} $body
     */
    private function assertRotateRejected(\Closure $body, string $field): void
    {
        $f = $this->fixture();
        $sent = $body($f);
        $before = $this->snapshot();
        $res = $this->layout($f['room']['id'], $sent);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']), json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($before, $this->snapshot());
    }

    /** @return array{furniture:list<array<string,mixed>>, items:list<array<string,mixed>>} */
    private static function rotateBody(array $f, array $desk = [], array $item = []): array
    {
        return [
            'furniture' => [array_replace(['id' => $f['desk']['id'], 'x_cm' => 80, 'y_cm' => 20, 'width_cm' => 60, 'depth_cm' => 120], $desk)],
            'items' => [array_replace(['id' => $f['items'][0]['id'], 'x_cm' => 120, 'y_cm' => 70, 'rotation' => 90], $item)],
        ];
    }

    public function testOnlyWidthIsRejected(): void
    {
        $this->assertRotateRejected(static function (array $f): array {
            $body = self::rotateBody($f);
            unset($body['furniture'][0]['depth_cm']);
            return $body;
        }, 'furniture');
    }

    public function testOnlyDepthIsRejected(): void
    {
        $this->assertRotateRejected(static function (array $f): array {
            $body = self::rotateBody($f);
            unset($body['furniture'][0]['width_cm']);
            return $body;
        }, 'furniture');
    }

    /** @return array<string, array{0:array<string,mixed>}> */
    public static function badSizes(): array
    {
        return [
            '下限より小さい' => [['width_cm' => 4]],
            '上限より大きい' => [['depth_cm' => 5001]],
            '小数' => [['width_cm' => 60.5]],
            '文字' => [['depth_cm' => '120']],
            'null' => [['width_cm' => null]],
        ];
    }

    /** @param array<string,mixed> $desk */
    #[\PHPUnit\Framework\Attributes\DataProvider('badSizes')]
    public function testSizeOutOfRangeIsRejected(array $desk): void
    {
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, $desk), 'furniture');
    }

    public function testRotatedFurniturePastWallIsRejected(): void
    {
        // 回した後の机 (80, 20) 60 × 300 は、下の端が 320（部屋の奥行き 300 を超える）
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, ['depth_cm' => 300]), 'furniture');
    }

    public function testFurnitureLargerThanRoomIsRejected(): void
    {
        // 部屋（400 × 300）より大きい（範囲の上限の中でも、部屋に収まらない）
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, ['x_cm' => 0, 'y_cm' => 0, 'width_cm' => 60, 'depth_cm' => 400]), 'furniture');
    }

    /** @return array<string, array{0:mixed}> */
    public static function badRotations(): array
    {
        return ['45' => [45], '360' => [360], '-90' => [-90], '文字' => ['90'], 'null' => [null]];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('badRotations')]
    public function testBadRotationIsRejected(mixed $rotation): void
    {
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, [], ['rotation' => $rotation]), 'items');
    }

    public function testRotationOnFurnitureRowIsRejected(): void
    {
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, ['rotation' => 90]), 'furniture');
    }

    public function testSizeOnItemRowIsRejected(): void
    {
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, [], ['width_cm' => 10, 'depth_cm' => 10]), 'items');
    }

    public function testRotatedItemOutsideIsRejected(): void
    {
        $this->assertRotateRejected(static fn (array $f): array => self::rotateBody($f, [], ['x_cm' => 401]), 'items');
    }

    public function testRotateWithFurnitureOfAnotherPersonIsRejected(): void
    {
        $this->assertRotateRejected(function (array $f): array {
            $place = $this->place($this->b['cookies']);
            $room = $this->room($this->b['cookies'], $place['id']);
            $shelf = $this->furniture($this->b['cookies'], $room['id'], ['name' => '棚']);
            $body = self::rotateBody($f);
            $body['furniture'][] = ['id' => $shelf['id'], 'x_cm' => 10, 'y_cm' => 10, 'width_cm' => 60, 'depth_cm' => 120];
            return $body;
        }, 'furniture');
    }

    public function testRotateWithItemOfAnotherRoomIsRejected(): void
    {
        $this->assertRotateRejected(function (array $f): array {
            $other = $this->room($this->a['cookies'], $f['place']['id'], ['name' => '居間']);
            $this->placeItem($this->a['cookies'], $f['loose']['id'], $other['id']);
            $body = self::rotateBody($f);
            $body['items'][] = ['id' => $f['loose']['id'], 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 90];
            return $body;
        }, 'items');
    }

    public function testMissingKeys(): void
    {
        $f = $this->fixture();
        $res = $this->layout($f['room']['id'], ['items' => []]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['furniture'], array_keys($res->body['error']['fields']));
    }
}
