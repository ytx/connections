<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\Response;

/** 結線の端を、別の端子へ替える（POST /connections/{id}/move） */
final class ConnectionMoveTest extends PlaceCase
{
    private const END_MESSAGE = 'この場所の実物のポートを選んでください';
    private const SAME_ITEM_MESSAGE = '同じ実物のポートどうしは、ケーブルをはさんでつないでください';
    private const UNKNOWN_KEY_MESSAGE = '知らない項目があります';

    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;
    /** @var array<string,mixed> */
    private array $place;
    /** @var array{id:int, ports:list<int>} HDMI メスが 2 個 */
    private array $tv;
    /** @var array{id:int, ports:list<int>} HDMI オス */
    private array $stick;
    /** @var array{id:int, ports:list<int>} DisplayPort メス */
    private array $monitor;
    /** @var array{id:int, ports:list<int>} HDMI オスが 2 個 */
    private array $hdmi;
    /** @var array<string,mixed> */
    private array $t;
    /** @var array<string,mixed> */
    private array $s;
    /** テレビの 1 個目（a）とスティック（b）の直接の結線 */
    private int $direct;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
        $c = $this->a['cookies'];
        $this->place = $this->place($c);
        $this->tv = $this->definitionWith($c, 'device', [['hdmi', 'female'], ['hdmi', 'female']], 'テレビ');
        $this->stick = $this->definitionWith($c, 'device', [['hdmi', 'male']], 'スティック');
        $this->monitor = $this->definitionWith($c, 'device', [['displayport', 'female']], 'モニタ');
        $this->hdmi = $this->definitionWith($c, 'cable', [['hdmi', 'male'], ['hdmi', 'male']], 'HDMI ケーブル');
        $this->t = $this->item($c, $this->place['id'], $this->tv['id']);
        $this->s = $this->item($c, $this->place['id'], $this->stick['id'], ['x' => 300]);
        $res = $this->connect($c, $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$this->s['id'], $this->stick['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->direct = $res->body['connections'][0]['id'];
    }

    /**
     * @param array<string,mixed> $body
     * @param array<string,string>|null $cookies
     */
    private function move(array $body, ?int $connectionId = null, ?array $cookies = null): Response
    {
        return $this->call('POST', '/connections/' . ($connectionId ?? $this->direct) . '/move', $body, $cookies ?? $this->a['cookies']);
    }

    /** @return array{item_id:int, port_id:int} */
    private static function end(int $itemId, int $portId): array
    {
        return ['item_id' => $itemId, 'port_id' => $portId];
    }

    /** @return list<list<array<string,mixed>>> 場所（updated_at を含む）、実物、結線、図に載せた行 */
    private function snapshot(): array
    {
        return [
            $this->pdo->query('SELECT * FROM places ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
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

    /** @param array<string,mixed> $c @return array{0:int,1:int,2:int,3:int,4:?string} */
    private static function flat(array $c): array
    {
        return [$c['a']['item_id'], $c['a']['port_id'], $c['b']['item_id'], $c['b']['port_id'], $c['warning']];
    }

    private function exists(int $connectionId): bool
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM connections WHERE id = ?');
        $st->execute([$connectionId]);
        return (int) $st->fetchColumn() === 1;
    }

    /**
     * 替えた応答：つなぐ API と同じ形で、結線が 1 つ。元の結線は無い
     *
     * @param array{0:int,1:int,2:int,3:int,4:?string} $expected
     * @return array<string,mixed> 新しい結線
     */
    private function assertMoved(Response $res, array $expected): array
    {
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['connections', 'item', 'definition'], array_keys($res->body));
        $this->assertNull($res->body['item']);
        $this->assertNull($res->body['definition']);
        $this->assertCount(1, $res->body['connections']);
        $this->assertSame($expected, self::flat($res->body['connections'][0]));
        $this->assertFalse($this->exists($this->direct), '元の結線が残っている');
        return $res->body['connections'][0];
    }

    public function testMoveTheASideOfADirectConnection(): void
    {
        $placesBefore = $this->snapshot()[0];
        // テレビの 1 個目 → 2 個目。スティック（b）は残る
        $res = $this->move(['from' => self::end($this->t['id'], $this->tv['ports'][0]), 'to' => self::end($this->t['id'], $this->tv['ports'][1])]);
        $moved = $this->assertMoved($res, [$this->t['id'], $this->tv['ports'][1], $this->s['id'], $this->stick['ports'][0], null]);
        $this->assertNotSame($this->direct, $moved['id']);
        $this->assertSame([$moved], $this->graph($this->a['cookies'], $this->place['id'])['connections']);
        $this->assertSame(1, $this->rows('connections'));
        // 場所の行（updated_at）は、つなぐと同じく変えない
        $this->assertSame($placesBefore, $this->snapshot()[0]);
    }

    public function testMoveTheBSideKeepsTheASide(): void
    {
        $s2 = $this->item($this->a['cookies'], $this->place['id'], $this->stick['id']);
        $res = $this->move(['from' => self::end($this->s['id'], $this->stick['ports'][0]), 'to' => self::end($s2['id'], $this->stick['ports'][0])]);
        $this->assertMoved($res, [$this->t['id'], $this->tv['ports'][0], $s2['id'], $this->stick['ports'][0], null]);
    }

    public function testMoveTheDeviceSideOfACableConnection(): void
    {
        $c = $this->a['cookies'];
        $t2 = $this->item($c, $this->place['id'], $this->tv['id']);
        $s2 = $this->item($c, $this->place['id'], $this->stick['id']);
        $k = $this->item($c, $this->place['id'], $this->hdmi['id']);
        $first = $this->connect($c, $this->place['id'], [$t2['id'], $this->tv['ports'][0]], [$k['id'], $this->hdmi['ports'][0]]);
        $second = $this->connect($c, $this->place['id'], [$k['id'], $this->hdmi['ports'][1]], [$s2['id'], $this->stick['ports'][0]]);
        $firstId = $first->body['connections'][0]['id'];
        $otherSide = $second->body['connections'][0];

        $res = $this->move(['from' => self::end($t2['id'], $this->tv['ports'][0]), 'to' => self::end($t2['id'], $this->tv['ports'][1])], $firstId);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([$t2['id'], $this->tv['ports'][1], $k['id'], $this->hdmi['ports'][0], null], self::flat($res->body['connections'][0]));
        $this->assertFalse($this->exists($firstId));
        // ケーブルの反対側の結線は、そのまま
        $graph = $this->graph($c, $this->place['id'])['connections'];
        $this->assertContains($otherSide, $graph);
        $this->assertCount(3, $graph);
    }

    public function testMismatchStillMovesWithWarning(): void
    {
        $c = $this->a['cookies'];
        // スティックの端を、モニタの DisplayPort へ（形が違う）
        $m = $this->item($c, $this->place['id'], $this->monitor['id']);
        $res = $this->move(['from' => self::end($this->s['id'], $this->stick['ports'][0]), 'to' => self::end($m['id'], $this->monitor['ports'][0])]);
        $moved = $this->assertMoved($res, [$this->t['id'], $this->tv['ports'][0], $m['id'], $this->monitor['ports'][0], 'shape']);

        // テレビの端を、もう 1 本のスティックへ（オスどうし）
        $s2 = $this->item($c, $this->place['id'], $this->stick['id']);
        $res = $this->move(['from' => self::end($m['id'], $this->monitor['ports'][0]), 'to' => self::end($s2['id'], $this->stick['ports'][0])], $moved['id']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $res2 = $this->move(['from' => self::end($this->t['id'], $this->tv['ports'][0]), 'to' => self::end($this->s['id'], $this->stick['ports'][0])], $res->body['connections'][0]['id']);
        $this->assertSame(201, $res2->status, json_encode($res2->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([$this->s['id'], $this->stick['ports'][0], $s2['id'], $this->stick['ports'][0], 'gender'], self::flat($res2->body['connections'][0]));
    }

    public function testSameEndChangesNothing(): void
    {
        $before = $this->snapshot();
        $from = self::end($this->s['id'], $this->stick['ports'][0]);
        $res = $this->move(['from' => $from, 'to' => $from]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([
            'connections' => $this->graph($this->a['cookies'], $this->place['id'])['connections'],
            'item' => null,
            'definition' => null,
        ], $res->body);
        $this->assertSame($this->direct, $res->body['connections'][0]['id']);
        $this->assertSame($before, $this->snapshot());
    }

    public function testFromMustBeAnEndOfTheConnection(): void
    {
        $before = $this->snapshot();
        $free = self::end($this->t['id'], $this->tv['ports'][1]);
        // 同じ実物の、結線の端でないポート
        $this->assertInvalid($this->move(['from' => $free, 'to' => self::end($this->t['id'], $this->tv['ports'][0])]), ['from' => self::END_MESSAGE]);
        // to が from と同じでも、端でなければ誤り
        $this->assertInvalid($this->move(['from' => $free, 'to' => $free]), ['from' => self::END_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testToMustBeAPortOfAnItemInThePlace(): void
    {
        $c = $this->a['cookies'];
        $other = $this->place($c, '実家');
        $elsewhere = $this->item($c, $other['id'], $this->stick['id']);
        $bc = $this->b['cookies'];
        $theirPlace = $this->place($bc, 'b の家');
        $theirDef = $this->definitionWith($bc, 'device', [['hdmi', 'male']], 'b のスティック');
        $theirs = $this->item($bc, $theirPlace['id'], $theirDef['id']);
        $from = self::end($this->s['id'], $this->stick['ports'][0]);
        $before = $this->snapshot();

        // ほかの場所の実物
        $this->assertInvalid($this->move(['from' => $from, 'to' => self::end($elsewhere['id'], $this->stick['ports'][0])]), ['to' => self::END_MESSAGE]);
        // ほかの人の実物（無い id と同じ）
        $this->assertInvalid($this->move(['from' => $from, 'to' => self::end($theirs['id'], $theirDef['ports'][0])]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from, 'to' => self::end(999999, $this->stick['ports'][0])]), ['to' => self::END_MESSAGE]);
        // その実物の定義の端子でない
        $m = $this->item($c, $this->place['id'], $this->monitor['id']);
        $before = $this->snapshot();
        $this->assertInvalid($this->move(['from' => $from, 'to' => self::end($m['id'], $this->stick['ports'][0])]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from, 'to' => self::end($m['id'], 999999)]), ['to' => self::END_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testBodyShape(): void
    {
        $from = self::end($this->s['id'], $this->stick['ports'][0]);
        $to = self::end($this->t['id'], $this->tv['ports'][1]);
        $before = $this->snapshot();
        $this->assertInvalid($this->move(['from' => $from, 'to' => $to, 'via' => null]), ['body' => self::UNKNOWN_KEY_MESSAGE]);
        $this->assertInvalid($this->move(['From' => $from, 'to' => $to]), ['from' => self::END_MESSAGE, 'body' => self::UNKNOWN_KEY_MESSAGE]);
        $this->assertInvalid($this->move([]), ['from' => self::END_MESSAGE, 'to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => [$this->s['id'], $this->stick['ports'][0]], 'to' => $to]), ['from' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from, 'to' => ['item_id' => (string) $this->t['id'], 'port_id' => $this->tv['ports'][1]]]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from, 'to' => $to + ['x' => 1]]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => $from, 'to' => ['item_id' => 0, 'port_id' => 1]]), ['to' => self::END_MESSAGE]);
        $this->assertInvalid($this->move(['from' => 5, 'to' => null]), ['from' => self::END_MESSAGE, 'to' => self::END_MESSAGE]);
        $this->assertSame($before, $this->snapshot());
    }

    public function testTakenPortKeepsTheOriginal(): void
    {
        $c = $this->a['cookies'];
        $s2 = $this->item($c, $this->place['id'], $this->stick['id']);
        // テレビの 2 個目は、もう 1 本のスティックとつながっている
        $this->assertSame(201, $this->connect($c, $this->place['id'], [$s2['id'], $this->stick['ports'][0]], [$this->t['id'], $this->tv['ports'][1]])->status);
        $before = $this->snapshot();

        // a の側（テレビの 2 個目）にも b の側（スティック）にも現れるポートへは替えない
        $res = $this->move(['from' => self::end($this->t['id'], $this->tv['ports'][0]), 'to' => self::end($this->t['id'], $this->tv['ports'][1])]);
        $this->assertError($res, 409, 'PORT_TAKEN');
        $this->assertSame('そのポートには、すでに結線があります。読み込み直してください', $res->body['error']['message']);
        $this->assertError($this->move(['from' => self::end($this->t['id'], $this->tv['ports'][0]), 'to' => self::end($s2['id'], $this->stick['ports'][0])]), 409, 'PORT_TAKEN');
        // 元の結線は、残っている
        $this->assertTrue($this->exists($this->direct));
        $this->assertSame($before, $this->snapshot());
    }

    public function testSameItemOnADirectConnectionNeedsACable(): void
    {
        $before = $this->snapshot();
        // 残るのはテレビの 1 個目。スティックの端を、テレビの 2 個目へ
        $this->assertInvalid(
            $this->move(['from' => self::end($this->s['id'], $this->stick['ports'][0]), 'to' => self::end($this->t['id'], $this->tv['ports'][1])]),
            ['to' => self::SAME_ITEM_MESSAGE],
        );
        $this->assertSame($before, $this->snapshot());
    }

    public function testCableEndRemainingMayMeetTheSameDevice(): void
    {
        $c = $this->a['cookies'];
        $t2 = $this->item($c, $this->place['id'], $this->tv['id']);
        $s2 = $this->item($c, $this->place['id'], $this->stick['id']);
        $k = $this->item($c, $this->place['id'], $this->hdmi['id']);
        $this->assertSame(201, $this->connect($c, $this->place['id'], [$t2['id'], $this->tv['ports'][0]], [$k['id'], $this->hdmi['ports'][0]])->status);
        $second = $this->connect($c, $this->place['id'], [$k['id'], $this->hdmi['ports'][1]], [$s2['id'], $this->stick['ports'][0]]);
        $secondId = $second->body['connections'][0]['id'];

        // 残るのはケーブルの端。スティックの端を、ケーブルの反対側と同じテレビの 2 個目へ
        $res = $this->move(['from' => self::end($s2['id'], $this->stick['ports'][0]), 'to' => self::end($t2['id'], $this->tv['ports'][1])], $secondId);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([$k['id'], $this->hdmi['ports'][1], $t2['id'], $this->tv['ports'][1], null], self::flat($res->body['connections'][0]));
    }

    public function testOthersMissingAndAnonymous(): void
    {
        $body = ['from' => self::end($this->s['id'], $this->stick['ports'][0]), 'to' => self::end($this->t['id'], $this->tv['ports'][1])];
        $before = $this->snapshot();
        $this->assertError($this->move($body, null, $this->b['cookies']), 404, 'NOT_FOUND');
        // 本文に誤りがあっても、持ち主でなければ 404
        $this->assertError($this->move(['nope' => 1], null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->move($body, 999999), 404, 'NOT_FOUND');
        $this->assertError($this->move($body, null, []), 401, 'UNAUTHENTICATED');
        $this->assertSame($before, $this->snapshot());
    }
}
