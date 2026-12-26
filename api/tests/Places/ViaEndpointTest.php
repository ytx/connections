<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\Response;
use App\Places\Items;

/** 直接の線に、ケーブルをはさむ（POST /connections/{id}/via） */
final class ViaEndpointTest extends PlaceCase
{
    private const VIA_MESSAGE = 'ポートが 2 個のケーブルを選んでください';
    private const VIA_BUSY_MESSAGE = 'つながっていないケーブルを選んでください';
    private const DIAGRAM_MESSAGE = 'この場所の結線図を選んでください';
    private const DIRECT_ONLY_MESSAGE = 'ケーブルをはさめるのは、直接の線だけです';

    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;
    /** @var array<string,mixed> */
    private array $place;
    /** @var array{id:int, ports:list<int>} HDMI メス */
    private array $tv;
    /** @var array{id:int, ports:list<int>} DisplayPort メス */
    private array $monitor;
    /** @var array{id:int, ports:list<int>} DisplayPort オス、HDMI オス */
    private array $dpHdmi;
    /** @var array<string,mixed> */
    private array $t;
    /** @var array<string,mixed> */
    private array $m;
    /** テレビとモニタの直接の結線 */
    private int $direct;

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
        $this->t = $this->item($c, $this->place['id'], $this->tv['id']);
        $this->m = $this->item($c, $this->place['id'], $this->monitor['id'], ['x' => 300]);
        $res = $this->connect($c, $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->direct = $res->body['connections'][0]['id'];
    }

    /** @param array<string,mixed> $body @param array<string,string>|null $cookies */
    private function via(array $body, ?int $connectionId = null, ?array $cookies = null): Response
    {
        return $this->call('POST', '/connections/' . ($connectionId ?? $this->direct) . '/via', $body, $cookies ?? $this->a['cookies']);
    }

    /** @return array{0:list<array<string,mixed>>, 1:list<array<string,mixed>>, 2:list<array<string,mixed>>} */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM connections ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
    }

    /** @param array<string,string> $fields */
    private function assertInvalid(Response $res, array $fields): void
    {
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame($fields, $res->body['error']['fields']);
    }

    /** @return array{0:int,1:int,2:int,3:int,4:?string} */
    private static function flat(array $c): array
    {
        return [$c['a']['item_id'], $c['a']['port_id'], $c['b']['item_id'], $c['b']['port_id'], $c['warning']];
    }

    /** 元の結線が消え、ケーブルをはさんだ 2 件がある（HDMI の端をテレビへ、DisplayPort の端をモニタへ） @param array<string,mixed> $body */
    private function assertThrough(array $body, int $cableId): void
    {
        $this->assertSame(['connections', 'item', 'definition'], array_keys($body));
        $this->assertSame([
            [$this->t['id'], $this->tv['ports'][0], $cableId, $this->dpHdmi['ports'][1], null],
            [$cableId, $this->dpHdmi['ports'][0], $this->m['id'], $this->monitor['ports'][0], null],
        ], array_map(self::flat(...), $body['connections']));
        $this->assertSame($body['connections'], $this->graph($this->a['cookies'], $this->place['id'])['connections']);
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM connections WHERE id = ?');
        $st->execute([$this->direct]);
        $this->assertSame(0, (int) $st->fetchColumn());
    }

    public function testPlacedCable(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id'], ['x' => 7, 'y' => 8]);
        $diagrams = $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC);

        $res = $this->via(['item_id' => $cable['id']]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertThrough($res->body, $cable['id']);
        $this->assertNull($res->body['item']);
        $this->assertNull($res->body['definition']);
        $this->assertSame(3, $this->rows('items'));
        // 図の載せ方は変えない
        $this->assertSame($diagrams, $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC));
    }

    public function testPlacedCableWithDiagram(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id']);
        $res = $this->via(['item_id' => $cable['id'], 'diagram_id' => $this->wholeOf($this->place['id'])]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertThrough($res->body, $cable['id']);
    }

    public function testNewCableFromDefinition(): void
    {
        $desk = $this->diagram($this->place['id'], '机');
        $res = $this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 150, 'y' => 40, 'diagram_id' => $desk]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $item = $res->body['item'];
        $this->assertSame($this->dpHdmi['id'], $item['definition_id']);
        $this->assertNull($item['name']);
        $this->assertSame($this->dpHdmi['id'], $res->body['definition']['id']);
        $this->assertSame('cable', $res->body['definition']['kind']);
        $this->assertThrough($res->body, $item['id']);
        // 送った図にだけ、via の位置で載る
        $st = $this->pdo->prepare('SELECT diagram_id, x, y FROM diagram_items WHERE item_id = ?');
        $st->execute([$item['id']]);
        $this->assertSame([['diagram_id' => $desk, 'x' => 150, 'y' => 40]], array_map(
            static fn (array $r): array => array_map('intval', $r),
            $st->fetchAll(\PDO::FETCH_ASSOC),
        ));
    }

    public function testDiagramIsRequiredForDefinition(): void
    {
        $before = $this->snapshot();
        $this->assertInvalid($this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0]), ['diagram_id' => self::DIAGRAM_MESSAGE]);
        $this->assertInvalid($this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0, 'diagram_id' => null]), ['diagram_id' => self::DIAGRAM_MESSAGE]);
        $other = $this->place($this->a['cookies'], '実家');
        $this->assertInvalid(
            $this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0, 'diagram_id' => $this->wholeOf($other['id'])]),
            ['diagram_id' => self::DIAGRAM_MESSAGE],
        );
        $this->assertSame($before, $this->snapshot());
    }

    public function testCableErrorsKeepTheOriginal(): void
    {
        $c = $this->a['cookies'];
        // つながっているケーブル
        $stick = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'スティック');
        $s = $this->item($c, $this->place['id'], $stick['id']);
        $busy = $this->item($c, $this->place['id'], $this->dpHdmi['id']);
        $this->assertSame(201, $this->connect($c, $this->place['id'], [$s['id'], $stick['ports'][0]], [$busy['id'], $this->dpHdmi['ports'][1]])->status);
        // 3 ポートのケーブル
        $split = $this->definitionWith($c, 'cable', [['hdmi', 'male'], ['hdmi', 'male'], ['hdmi', 'male']], '分岐ケーブル');
        $k3 = $this->item($c, $this->place['id'], $split['id']);
        // ほかの人の定義
        $theirs = $this->definitionWith($this->b['cookies'], 'cable', [['displayport', 'male'], ['hdmi', 'male']], 'b のケーブル');
        $before = $this->snapshot();

        $this->assertInvalid($this->via(['item_id' => $busy['id']]), ['via' => self::VIA_BUSY_MESSAGE]);
        $this->assertInvalid($this->via(['item_id' => $k3['id']]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['definition_id' => $split['id'], 'x' => 0, 'y' => 0, 'diagram_id' => $this->wholeOf($this->place['id'])]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['definition_id' => $theirs['id'], 'x' => 0, 'y' => 0, 'diagram_id' => $this->wholeOf($this->place['id'])]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['item_id' => $s['id']]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['item_id' => 999999]), ['via' => self::VIA_MESSAGE]);
        // 線の端の実物そのもの（つなぐ API と同じ文）
        $this->assertInvalid($this->via(['item_id' => $this->t['id']]), ['via' => 'つなぐ実物とは別のケーブルを選んでください']);
        $this->assertSame($before, $this->snapshot());
    }

    public function testOthersCableItemIsLikeAMissingId(): void
    {
        $bc = $this->b['cookies'];
        $theirPlace = $this->place($bc, 'b の家');
        $theirCable = $this->definitionWith($bc, 'cable', [['displayport', 'male'], ['hdmi', 'male']], 'b のケーブル');
        $theirItem = $this->item($bc, $theirPlace['id'], $theirCable['id']);
        $before = $this->snapshot();

        $this->assertInvalid($this->via(['item_id' => $theirItem['id']]), ['via' => self::VIA_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testCableItemOfAnotherPlaceIsLikeAMissingId(): void
    {
        $other = $this->place($this->a['cookies'], '実家');
        $cable = $this->item($this->a['cookies'], $other['id'], $this->dpHdmi['id']);
        $before = $this->snapshot();

        $this->assertInvalid($this->via(['item_id' => $cable['id']]), ['via' => self::VIA_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testPlacedCableWithDiagramOfAnotherPlace(): void
    {
        $cable = $this->item($this->a['cookies'], $this->place['id'], $this->dpHdmi['id']);
        $other = $this->place($this->a['cookies'], '実家');
        $before = $this->snapshot();

        $this->assertInvalid(
            $this->via(['item_id' => $cable['id'], 'diagram_id' => $this->wholeOf($other['id'])]),
            ['diagram_id' => self::DIAGRAM_MESSAGE],
        );
        $this->assertSame($before, $this->snapshot());
    }

    public function testBodyShape(): void
    {
        $before = $this->snapshot();
        $this->assertInvalid($this->via([]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['item_id' => '5']), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['item_id' => 5, 'definition_id' => 5]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'diagram_id' => $this->wholeOf($this->place['id'])]), ['via' => self::VIA_MESSAGE]);
        $this->assertInvalid($this->via(['auto' => true, 'x' => 0, 'y' => 0]), ['body' => '知らない項目があります']);
        $this->assertInvalid($this->via(['item_id' => 5, 'Via' => 1]), ['body' => '知らない項目があります']);
        $this->assertSame($before, $this->snapshot());
    }

    public function testTooManyItemsKeepsTheOriginal(): void
    {
        $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, ?, \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([Items::MAX_PER_PLACE - $this->rows('items'), $this->place['id'], $this->monitor['id']]);
        $before = $this->snapshot();

        $res = $this->via(['definition_id' => $this->dpHdmi['id'], 'x' => 0, 'y' => 0, 'diagram_id' => $this->wholeOf($this->place['id'])]);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame($before, $this->snapshot());
    }

    public function testCableEndConnectionIsRejected(): void
    {
        // テレビ → ケーブルの結線（直接の線でない）
        $c = $this->a['cookies'];
        $tv2 = $this->item($c, $this->place['id'], $this->tv['id']);
        $k = $this->item($c, $this->place['id'], $this->dpHdmi['id']);
        $end = $this->connect($c, $this->place['id'], [$tv2['id'], $this->tv['ports'][0]], [$k['id'], $this->dpHdmi['ports'][1]]);
        $this->assertSame(201, $end->status);
        $free = $this->item($c, $this->place['id'], $this->dpHdmi['id']);
        $before = $this->snapshot();

        $res = $this->via(['item_id' => $free['id']], $end->body['connections'][0]['id']);
        $this->assertInvalid($res, ['connection' => self::DIRECT_ONLY_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testOthersAndMissingAreNotFound(): void
    {
        $before = $this->snapshot();
        $this->assertError($this->via(['item_id' => 1], null, $this->b['cookies']), 404, 'NOT_FOUND');
        // 本文に誤りがあっても、持ち主でなければ 404
        $this->assertError($this->via(['nope' => 1], null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->via(['item_id' => 1], 999999), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->snapshot());
    }
}
