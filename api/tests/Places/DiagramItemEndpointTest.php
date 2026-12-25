<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\DiagramItems;
use App\Places\Diagrams;
use App\Places\Places;

/** 結線図に実物を載せる、外す、図ごとの位置の保存（POST /diagrams/{id}/items、DELETE /diagrams/{id}/items/{itemId}、PUT /diagrams/{id}/layout） */
final class DiagramItemEndpointTest extends PlaceCase
{
    private const NOT_IN_PLACE_MESSAGE = 'この場所に無い実物があります。読み込み直してください';
    private const NOT_ON_MESSAGE = 'この図に載っていない実物があります。読み込み直してください';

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

    /** 図に載っている行（item_id の順） @return list<array{0:int,1:int,2:int}> 実物の id、x、y */
    private function on(int $diagramId): array
    {
        $st = $this->pdo->prepare('SELECT item_id, x, y FROM diagram_items WHERE diagram_id = ? ORDER BY item_id');
        $st->execute([$diagramId]);
        return array_map(
            static fn (array $r): array => [(int) $r['item_id'], (int) $r['x'], (int) $r['y']],
            $st->fetchAll(\PDO::FETCH_ASSOC),
        );
    }

    /** @return list<array<string,mixed>> */
    private function allRows(): array
    {
        return $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    /**
     * 場所、2 枚目の図、機器の実物 2 つ（どの図にも載っていない）
     *
     * @return array{place:array<string,mixed>, diagram:int, i1:array<string,mixed>, i2:array<string,mixed>, def:array<string,mixed>}
     */
    private function fixture(): array
    {
        $place = $this->place($this->a['cookies']);
        $diagram = $this->diagram($place['id'], 'テレビまわり');
        $def = $this->create($this->a['cookies']);
        $i1 = $this->bareItem($this->a['cookies'], $place['id'], $def['id'], ['x' => 1, 'y' => 2]);
        $i2 = $this->bareItem($this->a['cookies'], $place['id'], $def['id'], ['x' => 3, 'y' => 4]);
        return compact('place', 'diagram', 'i1', 'i2', 'def');
    }

    /** @param array<string,mixed>|null $body */
    private function add(int $diagramId, ?array $body, ?array $cookies = null): \App\Http\Response
    {
        return $this->call('POST', "/diagrams/$diagramId/items", $body, $cookies ?? $this->a['cookies']);
    }

    /** @param array<string,mixed>|null $body */
    private function layout(int $diagramId, ?array $body, ?array $cookies = null): \App\Http\Response
    {
        return $this->call('PUT', "/diagrams/$diagramId/layout", $body, $cookies ?? $this->a['cookies']);
    }

    public function testAddOne(): void
    {
        $f = $this->fixture();
        $this->assertSame([], $this->allRows());
        $res = $this->add($f['diagram'], ['items' => [['id' => $f['i1']['id'], 'x' => 10, 'y' => -20]]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([[$f['i1']['id'], 10, -20]], $this->on($f['diagram']));
        // ほかの図（全体）には載らない
        $this->assertSame([], $this->on($this->wholeOf($f['place']['id'])));
        $graph = $this->graph($this->a['cookies'], $f['place']['id']);
        $this->assertSame([['diagram_id' => $f['diagram'], 'item_id' => $f['i1']['id'], 'x' => 10, 'y' => -20]], $graph['diagram_items']);
    }

    public function testAddMany(): void
    {
        $f = $this->fixture();
        $res = $this->add($f['diagram'], ['items' => [
            ['id' => $f['i2']['id'], 'x' => 100000, 'y' => -100000],
            ['id' => $f['i1']['id'], 'x' => 0, 'y' => 0],
        ]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([[$f['i1']['id'], 0, 0], [$f['i2']['id'], 100000, -100000]], $this->on($f['diagram']));
    }

    public function testAddAlreadyOnKeepsPosition(): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $stamps = $this->stamps();
        $this->clock->advance(3600);
        $res = $this->add($f['diagram'], ['items' => [
            ['id' => $f['i1']['id'], 'x' => 99, 'y' => 99],
            ['id' => $f['i2']['id'], 'x' => 7, 'y' => 8],
        ]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([[$f['i1']['id'], 5, 6], [$f['i2']['id'], 7, 8]], $this->on($f['diagram']));
        // すべて載っていても 200
        $again = $this->add($f['diagram'], ['items' => [['id' => $f['i1']['id'], 'x' => 1, 'y' => 1]]]);
        $this->assertSame(200, $again->status);
        $this->assertSame([[$f['i1']['id'], 5, 6], [$f['i2']['id'], 7, 8]], $this->on($f['diagram']));
        // 載せても、実物と図の updated_at は変わらない（位置と並びは内容ではない）
        $this->assertSame($stamps, $this->stamps());
    }

    /** 実物と図の updated_at（id の順） @return array{items:list<string>, diagrams:list<string>} */
    private function stamps(): array
    {
        return [
            'items' => $this->pdo->query('SELECT updated_at FROM items ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN),
            'diagrams' => $this->pdo->query('SELECT updated_at FROM diagrams ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN),
        ];
    }

    public function testAddCable(): void
    {
        $f = $this->fixture();
        $cable = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'HDMI ケーブル');
        $c = $this->bareItem($this->a['cookies'], $f['place']['id'], $cable['id']);
        $res = $this->add($f['diagram'], ['items' => [['id' => $c['id'], 'x' => 30, 'y' => 40]]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([[$c['id'], 30, 40]], $this->on($f['diagram']));
    }

    public function testAddUpToTheLimit(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $t = '2026-01-01 00:00:00';
        $st = $this->pdo->prepare('INSERT INTO items (place_id, definition_id, created_at, updated_at) VALUES (?, ?, ?, ?)');
        $rows = [];
        for ($i = 0; $i < 300; $i++) {
            $st->execute([$place['id'], $def['id'], $t, $t]);
            $rows[] = ['id' => (int) $this->pdo->lastInsertId(), 'x' => $i, 'y' => -$i];
        }
        $whole = $this->wholeOf($place['id']);
        $res = $this->add($whole, ['items' => $rows]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(300, $this->on($whole));
        $this->assertSame([$rows[299]['id'], 299, -299], $this->on($whole)[299]);
    }

    /** @return array<string, array{0:\Closure(int $i1, int $i2): mixed, 1:string}> 本文を作る関数、誤りの欄 */
    public static function badBodies(): array
    {
        return [
            '同じ id が 2 回' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 0, 'y' => 0], ['id' => $i1, 'x' => 1, 'y' => 1]]], 'items'],
            '0 件' => [static fn (int $i1, int $i2): array => ['items' => []], 'items'],
            '301 件' => [static fn (int $i1, int $i2): array => ['items' => array_map(
                static fn (int $n): array => ['id' => $n, 'x' => 0, 'y' => 0],
                range(1, 301),
            )], 'items'],
            '座標が範囲の外' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 100001, 'y' => 0]]], 'items'],
            '座標が範囲の外（負）' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 0, 'y' => -100001]]], 'items'],
            '座標が小数' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 1.5, 'y' => 0]]], 'items'],
            '座標が文字' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => '1', 'y' => 0]]], 'items'],
            '座標が無い' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 0]]], 'items'],
            'id が文字' => [static fn (int $i1, int $i2): array => ['items' => [['id' => (string) $i1, 'x' => 0, 'y' => 0]]], 'items'],
            'id が 0' => [static fn (int $i1, int $i2): array => ['items' => [['id' => 0, 'x' => 0, 'y' => 0]]], 'items'],
            '行に知らないキー' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 0, 'y' => 0, 'z' => 0]]], 'items'],
            '行が配列でない' => [static fn (int $i1, int $i2): array => ['items' => [$i1]], 'items'],
            'items が無い' => [static fn (int $i1, int $i2): array => [], 'items'],
            'items がオブジェクト' => [static fn (int $i1, int $i2): array => ['items' => ['id' => $i1, 'x' => 0, 'y' => 0]], 'items'],
            '一番上の段に知らないキー' => [static fn (int $i1, int $i2): array => ['items' => [['id' => $i1, 'x' => 0, 'y' => 0]], 'diagram_id' => 1], 'body'],
        ];
    }

    /** @param \Closure(int, int): array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('badBodies')]
    public function testAddRejectsBadBody(\Closure $body, string $field): void
    {
        $f = $this->fixture();
        $res = $this->add($f['diagram'], $body($f['i1']['id'], $f['i2']['id']));
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame([], $this->allRows());
    }

    /** @param \Closure(int, int): array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('badBodies')]
    public function testLayoutRejectsBadBody(\Closure $body, string $field): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $this->onDiagram($f['diagram'], $f['i2']['id'], 7, 8);
        $before = $this->allRows();
        $res = $this->layout($f['diagram'], $body($f['i1']['id'], $f['i2']['id']));
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->allRows());
    }

    public function testAddRejectsItemsOutsideThePlaceTheSameWay(): void
    {
        $f = $this->fixture();
        $other = $this->place($this->a['cookies'], '実家');
        $far = $this->bareItem($this->a['cookies'], $other['id'], $f['def']['id']);
        $bPlace = $this->place($this->b['cookies']);
        $theirs = $this->bareItem($this->b['cookies'], $bPlace['id'], $this->create($this->b['cookies'])['id']);
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $before = $this->allRows();

        foreach (['別の場所の実物' => $far['id'], 'ほかの人の実物' => $theirs['id'], '無い id' => 999999] as $label => $bad) {
            $res = $this->add($f['diagram'], ['items' => [
                ['id' => $f['i2']['id'], 'x' => 0, 'y' => 0],
                ['id' => $bad, 'x' => 0, 'y' => 0],
            ]]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['items' => self::NOT_IN_PLACE_MESSAGE], $res->body['error']['fields'], $label);
            // 1 件も載らない
            $this->assertSame($before, $this->allRows(), $label);
        }
    }

    public function testAddToOthersDiagramIsNotFound(): void
    {
        $f = $this->fixture();
        $bPlace = $this->place($this->b['cookies']);
        $theirs = $this->wholeOf($bPlace['id']);
        $this->assertError($this->add($theirs, ['items' => [['id' => $f['i1']['id'], 'x' => 0, 'y' => 0]]]), 404, 'NOT_FOUND');
        // 誤った本文でも 404（持ち主を先に確かめる）
        $this->assertError($this->add($theirs, ['items' => []]), 404, 'NOT_FOUND');
        $this->assertError($this->add(999999, ['items' => [['id' => $f['i1']['id'], 'x' => 0, 'y' => 0]]]), 404, 'NOT_FOUND');
        foreach (['abc', '0', '01'] as $bad) {
            $this->assertError($this->call('POST', "/diagrams/$bad/items", ['items' => [['id' => $f['i1']['id'], 'x' => 0, 'y' => 0]]], $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame([], $this->allRows());
    }

    public function testRequiresLogin(): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id']);
        $body = ['items' => [['id' => $f['i1']['id'], 'x' => 0, 'y' => 0]]];
        $this->assertError($this->add($f['diagram'], $body, []), 401, 'UNAUTHENTICATED');
        $this->assertError($this->layout($f['diagram'], $body, []), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', "/diagrams/{$f['diagram']}/items/{$f['i1']['id']}"), 401, 'UNAUTHENTICATED');
    }

    public function testRemoveKeepsItemConnectionsAndPlacement(): void
    {
        $c = $this->a['cookies'];
        $place = $this->place($c);
        $whole = $this->wholeOf($place['id']);
        $second = $this->diagram($place['id']);
        $tv = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($c, 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->bareItem($c, $place['id'], $tv['id']);
        $s = $this->bareItem($c, $place['id'], $stick['id']);
        $this->assertSame(201, $this->connect($c, $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $stick['ports'][0]])->status);
        $room = $this->room($c, $place['id']);
        $this->placeItem($c, $t['id'], $room['id'], ['x_cm' => 120, 'y_cm' => 80, 'rotation' => 90]);
        foreach ([$whole, $second] as $d) {
            $this->onDiagram($d, $t['id'], 1, 2);
            $this->onDiagram($d, $s['id'], 3, 4);
        }
        $items = $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
        $connections = $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);

        $res = $this->call('DELETE', "/diagrams/$second/items/{$t['id']}", null, $c);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([[$s['id'], 3, 4]], $this->on($second));
        // ほかの図の行、実物、結線、部屋と配置図での位置は残る
        $this->assertSame([[$t['id'], 1, 2], [$s['id'], 3, 4]], $this->on($whole));
        $this->assertSame($items, $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
        $this->assertSame($connections, $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
        $placed = $this->graph($c, $place['id'])['items'][0];
        $this->assertSame([$room['id'], 120, 80, 90], [$placed['room_id'], $placed['plan_x_cm'], $placed['plan_y_cm'], $placed['rotation']]);

        // もう載っていない → 404。また載せられる
        $this->assertError($this->call('DELETE', "/diagrams/$second/items/{$t['id']}", null, $c), 404, 'NOT_FOUND');
        $this->assertSame(200, $this->add($second, ['items' => [['id' => $t['id'], 'x' => 9, 'y' => 9]]])->status);
        $this->assertSame([[$t['id'], 9, 9], [$s['id'], 3, 4]], $this->on($second));
    }

    public function testRemoveNotOnOrOthersIsNotFound(): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id']);
        // 載っていない実物
        $this->assertError($this->call('DELETE', "/diagrams/{$f['diagram']}/items/{$f['i2']['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
        // ほかの人の図（載っている行があっても）
        $this->assertError($this->call('DELETE', "/diagrams/{$f['diagram']}/items/{$f['i1']['id']}", null, $this->b['cookies']), 404, 'NOT_FOUND');
        // 無い図、無い実物、読めない id
        $this->assertError($this->call('DELETE', "/diagrams/999999/items/{$f['i1']['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/diagrams/{$f['diagram']}/items/999999", null, $this->a['cookies']), 404, 'NOT_FOUND');
        foreach (['abc', '0', '-1'] as $bad) {
            $this->assertError($this->call('DELETE', "/diagrams/{$f['diagram']}/items/$bad", null, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/diagrams/$bad/items/{$f['i1']['id']}", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame([[$f['i1']['id'], 0, 0]], $this->on($f['diagram']));
    }

    public function testLayoutMovesOnlyThatDiagram(): void
    {
        $f = $this->fixture();
        $whole = $this->wholeOf($f['place']['id']);
        foreach ([$whole, $f['diagram']] as $d) {
            $this->onDiagram($d, $f['i1']['id'], 5, 6);
            $this->onDiagram($d, $f['i2']['id'], 7, 8);
        }
        $items = $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
        $this->clock->advance(3600);

        $res = $this->layout($f['diagram'], ['items' => [['id' => $f['i2']['id'], 'x' => -100000, 'y' => 100000]]]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([[$f['i1']['id'], 5, 6], [$f['i2']['id'], -100000, 100000]], $this->on($f['diagram']));
        // 同じ実物が載っているほかの図は変わらない
        $this->assertSame([[$f['i1']['id'], 5, 6], [$f['i2']['id'], 7, 8]], $this->on($whole));
        // 実物の行（updated_at など）は変わらない（位置は図の行だけが持つ）
        $this->assertSame($items, $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));

        $res = $this->layout($f['diagram'], ['items' => [
            ['id' => $f['i1']['id'], 'x' => 11, 'y' => 12],
            ['id' => $f['i2']['id'], 'x' => 13, 'y' => 14],
        ]]);
        $this->assertSame(200, $res->status);
        $this->assertSame([[$f['i1']['id'], 11, 12], [$f['i2']['id'], 13, 14]], $this->on($f['diagram']));
    }

    public function testLayoutRejectsItemsNotOnTheDiagram(): void
    {
        $f = $this->fixture();
        $whole = $this->wholeOf($f['place']['id']);
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        // i2 は全体にだけ載っている
        $this->onDiagram($whole, $f['i2']['id'], 7, 8);
        $other = $this->place($this->a['cookies'], '実家');
        $far = $this->bareItem($this->a['cookies'], $other['id'], $f['def']['id']);
        $this->onDiagram($this->wholeOf($other['id']), $far['id']);
        $before = $this->allRows();

        foreach (['ほかの図にだけ載っている' => $f['i2']['id'], '別の場所の実物' => $far['id'], '無い id' => 999999] as $label => $bad) {
            $res = $this->layout($f['diagram'], ['items' => [
                ['id' => $f['i1']['id'], 'x' => 50, 'y' => 50],
                ['id' => $bad, 'x' => 0, 'y' => 0],
            ]]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['items' => self::NOT_ON_MESSAGE], $res->body['error']['fields'], $label);
            // 1 件も変わらない
            $this->assertSame($before, $this->allRows(), $label);
        }
    }

    public function testLayoutOfOthersDiagramIsNotFound(): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $body = ['items' => [['id' => $f['i1']['id'], 'x' => 50, 'y' => 50]]];
        $this->assertError($this->layout($f['diagram'], $body, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->layout($f['diagram'], ['items' => []], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->layout(999999, $body), 404, 'NOT_FOUND');
        foreach (['abc', '0'] as $bad) {
            $this->assertError($this->call('PUT', "/diagrams/$bad/layout", $body, $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame([[$f['i1']['id'], 5, 6]], $this->on($f['diagram']));
    }

    public function testDeletingItemRemovesItFromEveryDiagram(): void
    {
        $f = $this->fixture();
        $whole = $this->wholeOf($f['place']['id']);
        foreach ([$whole, $f['diagram']] as $d) {
            $this->onDiagram($d, $f['i1']['id'], 5, 6);
            $this->onDiagram($d, $f['i2']['id'], 7, 8);
        }
        $this->assertSame(200, $this->call('DELETE', "/items/{$f['i1']['id']}", null, $this->a['cookies'])->status);
        $this->assertSame([[$f['i2']['id'], 7, 8]], $this->on($whole));
        $this->assertSame([[$f['i2']['id'], 7, 8]], $this->on($f['diagram']));
    }

    private function repo(\PDO $pdo): DiagramItems
    {
        $places = new Places($pdo, $this->clock->closure());
        return new DiagramItems($pdo, $places, new Diagrams($pdo, $this->clock->closure(), $places));
    }

    /**
     * 1 本目の接続が場所の行を押さえたまま、2 本目の接続で DiagramItems を呼ぶ。
     * 2 本目は、トランザクションの最初の文（場所の行の FOR UPDATE）で待って時間切れ（1205）になり、
     * その前に、書き込む文やロックの文を送っていないこと
     *
     * @param \Closure(DiagramItems, int $diagramId, int $itemId, int $ownerId): void $call
     */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $before = $this->allRows();

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $repo = $this->repo($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$f['place']['id']]);
        $second->sqls = [];
        try {
            $call($repo, $f['diagram'], $f['i1']['id'], $this->a['id']);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, $begin + 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        $this->assertNotSame(0, $begin, 'トランザクションの前に、場所の id を読んでいない');
        foreach (array_slice($second->sqls, 0, $begin) as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(INSERT|UPDATE|DELETE)\b|FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、図と実物の行を待たずに押さえられる
        $this->pdo->query('SELECT id FROM diagrams FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->query('SELECT diagram_id FROM diagram_items FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->query('SELECT id FROM items FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, $this->allRows());
        $this->assertFalse($second->inTransaction());
    }

    public function testAddLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (DiagramItems $repo, int $diagramId, int $itemId, int $ownerId): void {
            $repo->add($diagramId, $ownerId, [['id' => $itemId, 'x' => 1, 'y' => 1]]);
        });
    }

    public function testRemoveLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (DiagramItems $repo, int $diagramId, int $itemId, int $ownerId): void {
            $repo->remove($diagramId, $ownerId, $itemId);
        });
    }

    public function testLayoutLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (DiagramItems $repo, int $diagramId, int $itemId, int $ownerId): void {
            $repo->layout($diagramId, $ownerId, [['id' => $itemId, 'x' => 1, 'y' => 1]]);
        });
    }

    public function testDiagramMovedAwayBeforeLockIsNotFound(): void
    {
        $f = $this->fixture();
        $this->onDiagram($f['diagram'], $f['i1']['id'], 5, 6);
        $second = RecordingPdo::open();
        $repo = $this->repo($second);
        $second->beforeBegin = function () use ($f): void {
            $this->pdo->prepare('DELETE FROM diagrams WHERE id = ?')->execute([$f['diagram']]);
        };
        foreach ([
            fn () => $repo->add($f['diagram'], $this->a['id'], [['id' => $f['i2']['id'], 'x' => 0, 'y' => 0]]),
            fn () => $repo->layout($f['diagram'], $this->a['id'], [['id' => $f['i1']['id'], 'x' => 0, 'y' => 0]]),
        ] as $call) {
            try {
                $call();
                $this->fail('見つかってしまう');
            } catch (\OutOfBoundsException) {
            }
            $this->assertFalse($second->inTransaction());
        }
        $this->assertFalse($repo->remove($f['diagram'], $this->a['id'], $f['i1']['id']));
        $this->assertSame([], $this->allRows());
    }
}
