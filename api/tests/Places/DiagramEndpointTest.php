<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\Diagrams;
use App\Places\Places;

/** 結線図の API（作る、名前を変える、消す）と、場所の内容（graph）の diagrams、diagram_items */
final class DiagramEndpointTest extends PlaceCase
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
    private function diagramRows(): array
    {
        return $this->pdo->query('SELECT * FROM diagrams ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** その場所の結線図の行（ログインのときにできた、ほかの場所の「全体」を除く） @return list<array<string,mixed>> */
    private function diagramRowsIn(int $placeId): array
    {
        $st = $this->pdo->prepare('SELECT * FROM diagrams WHERE place_id = ? ORDER BY id');
        $st->execute([$placeId]);
        return $st->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** @return list<array<string,mixed>> */
    private function diagramItemRows(): array
    {
        return $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function testConstants(): void
    {
        $this->assertSame('全体', Diagrams::DEFAULT_NAME);
        $this->assertSame(20, Diagrams::MAX_PER_PLACE);
    }

    public function testNewPlaceHasOneWholeDiagram(): void
    {
        $this->clock->advance(3600);
        $place = $this->place($this->a['cookies']);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertCount(1, $graph['diagrams']);
        $this->assertSame(['id', 'name'], array_keys($graph['diagrams'][0]));
        $this->assertSame('全体', $graph['diagrams'][0]['name']);
        $this->assertSame([], $graph['diagram_items']);
        $rows = $this->diagramRowsIn($place['id']);
        $this->assertCount(1, $rows);
        $this->assertSame($place['id'], (int) $rows[0]['place_id']);
        $this->assertSame(['2026-01-01 01:00:00', '2026-01-01 01:00:00'], [$rows[0]['created_at'], $rows[0]['updated_at']]);
    }

    public function testCreateAppearsInGraph(): void
    {
        $place = $this->place($this->a['cookies']);
        $whole = $this->wholeOf($place['id']);
        $this->clock->advance(86400);
        $res = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => ' テレビまわり '], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        // 部屋の API と同じ包み方
        $this->assertSame(['diagram'], array_keys($res->body));
        $this->assertSame(['id', 'name'], array_keys($res->body['diagram']));
        $this->assertIsInt($res->body['diagram']['id']);
        $this->assertSame('テレビまわり', $res->body['diagram']['name']);
        // 同じ名前が 2 つあってもよい。60 文字は通る
        $same = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => 'テレビまわり'], $this->a['cookies']);
        $this->assertSame(201, $same->status);
        $long = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => str_repeat('あ', 60)], $this->a['cookies']);
        $this->assertSame(201, $long->status);

        $graph = $this->graph($this->a['cookies'], $place['id']);
        // id の順
        $this->assertSame([['id' => $whole, 'name' => '全体'], $res->body['diagram'], $same->body['diagram'], $long->body['diagram']], $graph['diagrams']);
        $row = $this->diagramRowsIn($place['id'])[1];
        $this->assertSame(['2026-01-02 00:00:00', '2026-01-02 00:00:00'], [$row['created_at'], $row['updated_at']]);
    }

    public function testGraphListsDiagramItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $whole = $this->wholeOf($place['id']);
        $second = $this->diagram($place['id'], 'テレビまわり');
        $def = $this->create($this->a['cookies']);
        $i1 = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $i2 = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $far = $this->bareItem($this->a['cookies'], $other['id'], $def['id']);
        $this->onDiagram($second, $i1['id'], 5, 6);
        $this->onDiagram($whole, $i2['id'], -10, 20);
        $this->onDiagram($whole, $i1['id'], 1, 2);
        $this->onDiagram($this->wholeOf($other['id']), $far['id'], 9, 9);

        $graph = $this->graph($this->a['cookies'], $place['id']);
        // diagram_id、item_id の順。ほかの場所の行は出ない
        $this->assertSame([
            ['diagram_id' => $whole, 'item_id' => $i1['id'], 'x' => 1, 'y' => 2],
            ['diagram_id' => $whole, 'item_id' => $i2['id'], 'x' => -10, 'y' => 20],
            ['diagram_id' => $second, 'item_id' => $i1['id'], 'x' => 5, 'y' => 6],
        ], $graph['diagram_items']);
        // 実物には、結線図での位置（x、y）を持たない
        $this->assertArrayNotHasKey('x', $graph['items'][0]);
        $this->assertArrayNotHasKey('y', $graph['items'][0]);
    }

    public function testUpdate(): void
    {
        $place = $this->place($this->a['cookies']);
        $id = $this->wholeOf($place['id']);
        $this->clock->advance(86400);
        $res = $this->call('PUT', "/diagrams/$id", ['name' => '　配線 '], $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['diagram' => ['id' => $id, 'name' => '配線']], $res->body);
        $this->assertSame([$res->body['diagram']], $this->graph($this->a['cookies'], $place['id'])['diagrams']);
        $row = $this->diagramRowsIn($place['id'])[0];
        $this->assertSame(['2026-01-01 00:00:00', '2026-01-02 00:00:00'], [$row['created_at'], $row['updated_at']]);
        // 同じ内容でもう一度送っても 200
        $again = $this->call('PUT', "/diagrams/$id", ['name' => '配線'], $this->a['cookies']);
        $this->assertSame(200, $again->status);
        $this->assertSame(['diagram' => ['id' => $id, 'name' => '配線']], $again->body);
    }

    public function testDeleteKeepsItemsAndConnections(): void
    {
        $place = $this->place($this->a['cookies']);
        $whole = $this->wholeOf($place['id']);
        $keep = $this->diagram($place['id'], '残す');
        $tv = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->bareItem($this->a['cookies'], $place['id'], $tv['id']);
        $s = $this->bareItem($this->a['cookies'], $place['id'], $stick['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $place['id'], [$t['id'], $tv['ports'][0]], [$s['id'], $stick['ports'][0]])->status);
        foreach ([$whole, $keep] as $d) {
            $this->onDiagram($d, $t['id']);
            $this->onDiagram($d, $s['id']);
        }

        $res = $this->call('DELETE', "/diagrams/$whole", null, $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([['id' => $keep, 'name' => '残す']], $graph['diagrams']);
        // 消した図の行だけが消える。実物と結線は残る
        $this->assertSame([$keep, $keep], array_column($graph['diagram_items'], 'diagram_id'));
        $this->assertSame(2, $this->rows('diagram_items'));
        $this->assertCount(2, $graph['items']);
        $this->assertCount(1, $graph['connections']);
        // もう一度消すと 404
        $this->assertError($this->call('DELETE', "/diagrams/$whole", null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testDeletingLastDiagramLeavesPlaceOpen(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $this->onDiagram($this->wholeOf($place['id']), $item['id']);
        $res = $this->call('DELETE', '/diagrams/' . $this->wholeOf($place['id']), null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([], $graph['diagrams']);
        $this->assertSame([], $graph['diagram_items']);
        $this->assertCount(1, $graph['items']);
        // 0 枚から、また作れる
        $this->assertSame(201, $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => '新しい図'], $this->a['cookies'])->status);
    }

    public function testTooMany(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        // 「全体」と合わせて 20 枚
        for ($i = 1; $i < Diagrams::MAX_PER_PLACE; $i++) {
            $res = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => "図 $i"], $this->a['cookies']);
            $this->assertSame(201, $res->status);
        }
        $before = $this->diagramRows();
        $res = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => '21 枚目'], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所の結線図は 20 枚までです', $res->body['error']['message']);
        $this->assertSame($before, $this->diagramRows());
        // 上限は場所ごと
        $this->assertSame(201, $this->call('POST', "/places/{$other['id']}/diagrams", ['name' => '図'], $this->a['cookies'])->status);
    }

    /** @return array<string, array{0:array<string,mixed>, 1:string}> 本文と、誤りの欄 */
    public static function invalidBodies(): array
    {
        return [
            '名前が空' => [['name' => '　'], 'name'],
            '名前が長い' => [['name' => str_repeat('あ', 61)], 'name'],
            '名前が無い' => [[], 'name'],
            '名前が数' => [['name' => 1], 'name'],
            '余計なキー' => [['name' => '図', 'place_id' => 1], 'body'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidBodies')]
    public function testInvalidCreate(array $body, string $field): void
    {
        $place = $this->place($this->a['cookies']);
        $before = $this->diagramRows();
        $res = $this->call('POST', "/places/{$place['id']}/diagrams", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->diagramRows());
    }

    /** @param array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('invalidBodies')]
    public function testInvalidUpdate(array $body, string $field): void
    {
        $place = $this->place($this->a['cookies']);
        $before = $this->diagramRows();
        $res = $this->call('PUT', '/diagrams/' . $this->wholeOf($place['id']), $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame($before, $this->diagramRows());
    }

    public function testErrorMessages(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => '', 'x' => 1], $this->a['cookies']);
        $this->assertSame(['name' => '名前を入れてください', 'body' => '知らない項目があります'], $res->body['error']['fields']);
        $res = $this->call('POST', "/places/{$place['id']}/diagrams", ['name' => str_repeat('あ', 61)], $this->a['cookies']);
        $this->assertSame(['name' => '名前は 60 文字以内で入れてください'], $res->body['error']['fields']);
    }

    public function testNeedsLogin(): void
    {
        $place = $this->place($this->a['cookies']);
        $id = $this->wholeOf($place['id']);
        $before = $this->diagramRows();
        $this->assertError($this->call('POST', "/places/{$place['id']}/diagrams", ['name' => '図']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', "/diagrams/$id", ['name' => '図']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', "/diagrams/$id"), 401, 'UNAUTHENTICATED');
        $this->assertSame($before, $this->diagramRows());
    }

    public function testOthersAreNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $id = $this->wholeOf($place['id']);
        $def = $this->create($this->a['cookies']);
        $item = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $this->onDiagram($id, $item['id']);
        $before = [$this->diagramRows(), $this->diagramItemRows()];
        $this->assertError($this->call('POST', "/places/{$place['id']}/diagrams", ['name' => '図'], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/diagrams/$id", ['name' => '図'], $this->b['cookies']), 404, 'NOT_FOUND');
        // 誤った本文でも、ほかの人のものは 404（422 で、あることを教えない）
        $this->assertError($this->call('POST', "/places/{$place['id']}/diagrams", ['name' => ''], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('PUT', "/diagrams/$id", ['name' => ''], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/diagrams/$id", null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, [$this->diagramRows(), $this->diagramItemRows()]);
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $bad) {
            $this->assertError($this->call('PUT', "/diagrams/$bad", ['name' => '図'], $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/diagrams/$bad", null, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('POST', "/places/$bad/diagrams", ['name' => '図'], $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame($before, [$this->diagramRows(), $this->diagramItemRows()]);
        // ほかの人の graph にも出ない
        $mine = $this->place($this->b['cookies']);
        $this->assertSame([$this->wholeOf($mine['id'])], array_column($this->graph($this->b['cookies'], $mine['id'])['diagrams'], 'id'));
    }

    public function testDeletingPlaceDeletesDiagrams(): void
    {
        $place = $this->place($this->a['cookies']);
        $keep = $this->place($this->a['cookies'], '実家');
        $def = $this->create($this->a['cookies']);
        $item = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $kept = $this->bareItem($this->a['cookies'], $keep['id'], $def['id']);
        $this->onDiagram($this->wholeOf($place['id']), $item['id']);
        $this->onDiagram($this->diagram($place['id']), $item['id']);
        $this->onDiagram($this->wholeOf($keep['id']), $kept['id']);
        $this->assertSame(200, $this->call('DELETE', "/places/{$place['id']}", null, $this->a['cookies'])->status);
        // 残るのは、ログインのときにできた 2 人の「自宅」の図と、残した場所の図
        $this->assertSame(
            [$this->firstPlaceOf($this->a['id']), $this->firstPlaceOf($this->b['id']), $keep['id']],
            array_map('intval', array_column($this->diagramRows(), 'place_id')),
        );
        $this->assertSame([$kept['id']], array_map('intval', array_column($this->diagramItemRows(), 'item_id')));
    }

    public function testDeletingUserDeletesDiagrams(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $this->onDiagram($this->wholeOf($place['id']), $item['id']);
        $this->onDiagram($this->diagram($place['id']), $item['id']);
        $other = $this->place($this->b['cookies']);
        $otherDef = $this->create($this->b['cookies']);
        $otherItem = $this->bareItem($this->b['cookies'], $other['id'], $otherDef['id']);
        $this->onDiagram($this->wholeOf($other['id']), $otherItem['id']);

        $bFirst = $this->firstPlaceOf($this->b['id']);
        $this->assertSame(200, $this->call('DELETE', '/me', null, $this->a['cookies'])->status);
        // 連鎖で、図と、図に載せた行も消える（ログインのときにできた「自宅」の図も）。ほかの人のものは残る
        $this->assertSame([$bFirst, $other['id']], array_map('intval', array_column($this->diagramRows(), 'place_id')));
        $this->assertSame([$otherItem['id']], array_map('intval', array_column($this->diagramItemRows(), 'item_id')));
    }

    public function testDeletingItemRemovesItFromDiagrams(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $gone = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $kept = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        foreach ([$this->wholeOf($place['id']), $this->diagram($place['id'])] as $d) {
            $this->onDiagram($d, $gone['id']);
            $this->onDiagram($d, $kept['id']);
        }
        $this->assertSame(200, $this->call('DELETE', "/items/{$gone['id']}", null, $this->a['cookies'])->status);
        $this->assertSame([$kept['id'], $kept['id']], array_map('intval', array_column($this->diagramItemRows(), 'item_id')));
        // 図は消えない（この場所の 2 枚と、ログインのときにできた 2 人の「自宅」の図）
        $this->assertCount(2, $this->diagramRowsIn($place['id']));
        $this->assertSame(4, $this->rows('diagrams'));
    }

    // ---- ロックの順（RoomLockOrderTest と同じ形） ----

    private function diagrams(\PDO $pdo): Diagrams
    {
        return new Diagrams($pdo, $this->clock->closure(), new Places($pdo, $this->clock->closure()));
    }

    /** @return array{0:int, 1:int, 2:int} 持ち主の id、場所の id、結線図の id */
    private function lockFixture(): array
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->create($this->a['cookies']);
        $item = $this->bareItem($this->a['cookies'], $place['id'], $def['id']);
        $id = $this->wholeOf($place['id']);
        $this->onDiagram($id, $item['id']);
        return [$this->a['id'], $place['id'], $id];
    }

    /** @param \Closure(Diagrams, int $diagramId, int $ownerId, int $placeId): void $call */
    private function assertWaitsForPlaceFirst(\Closure $call): void
    {
        [$ownerId, $placeId, $diagramId] = $this->lockFixture();
        $before = [$this->diagramRows(), $this->diagramItemRows()];

        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $diagrams = $this->diagrams($second);

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$placeId]);
        $second->sqls = [];
        try {
            $call($diagrams, $diagramId, $ownerId, $placeId);
            $this->fail('ロックの待ちにならない');
        } catch (\PDOException $e) {
            $this->assertSame(1205, $e->errorInfo[1] ?? null, $e->getMessage());
        }
        // トランザクションを始めた後の最初の文が、場所の行のロック（そこで時間切れになった）
        $begin = array_search('BEGIN', $second->sqls, true);
        $this->assertIsInt($begin, implode("\n", $second->sqls));
        $inTransaction = array_slice($second->sqls, $begin + 1);
        $this->assertCount(1, $inTransaction, implode("\n", $inTransaction));
        $this->assertMatchesRegularExpression('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $inTransaction[0]);
        // トランザクションの前の文（場所の id を知るための読み）は、書き込みも、ロックもしない
        foreach (array_slice($second->sqls, 0, $begin) as $sql) {
            $this->assertDoesNotMatchRegularExpression('/^\s*(INSERT|UPDATE|DELETE)\b|FOR (UPDATE|SHARE)/is', $sql, $sql);
        }
        // 1 本目は、図と、図に載せた行を待たずに押さえられる
        $st = $this->pdo->prepare('SELECT id FROM diagrams WHERE id = ? FOR UPDATE NOWAIT');
        $st->execute([$diagramId]);
        $this->assertSame($diagramId, (int) $st->fetchColumn());
        $this->pdo->query('SELECT diagram_id FROM diagram_items FOR UPDATE NOWAIT')->fetchAll();
        $this->pdo->rollBack();

        $this->assertSame($before, [$this->diagramRows(), $this->diagramItemRows()]);
        $this->assertFalse($second->inTransaction());
    }

    public function testCreateLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Diagrams $diagrams, int $diagramId, int $ownerId, int $placeId): void {
            $diagrams->create($placeId, $ownerId, 'テレビまわり');
        });
    }

    public function testRenameLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Diagrams $diagrams, int $diagramId, int $ownerId): void {
            $diagrams->rename($diagramId, $ownerId, '配線');
        });
    }

    public function testDeleteLocksPlaceFirst(): void
    {
        $this->assertWaitsForPlaceFirst(static function (Diagrams $diagrams, int $diagramId, int $ownerId): void {
            $diagrams->delete($diagramId, $ownerId);
        });
    }

    /**
     * 場所の id を読んだ後、トランザクションを始める直前に図が消えたら、何もせず見つからない扱い（false）
     *
     * @param \Closure(Diagrams, int $diagramId, int $ownerId): bool $call
     */
    private function assertRemovedBeforeLockIsNotFound(\Closure $call): void
    {
        [$ownerId, , $diagramId] = $this->lockFixture();
        $second = RecordingPdo::open();
        $diagrams = $this->diagrams($second);
        $before = null;
        $second->beforeBegin = function () use ($diagramId, &$before): void {
            $this->pdo->prepare('DELETE FROM diagrams WHERE id = ?')->execute([$diagramId]);
            $before = [$this->diagramRows(), $this->diagramItemRows()];
        };
        $this->assertFalse($call($diagrams, $diagramId, $ownerId));
        $this->assertNotNull($before, 'トランザクションの前に変わっていない');
        $this->assertSame($before, [$this->diagramRows(), $this->diagramItemRows()]);
        $this->assertFalse($second->inTransaction());
    }

    public function testRenameOfDiagramRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Diagrams $d, int $diagramId, int $ownerId): bool => $d->rename($diagramId, $ownerId, '配線'));
    }

    public function testDeleteOfDiagramRemovedBeforeLockIsNotFound(): void
    {
        $this->assertRemovedBeforeLockIsNotFound(static fn (Diagrams $d, int $diagramId, int $ownerId): bool => $d->delete($diagramId, $ownerId));
    }

    public function testPlaceIdOfAndInLockedPlace(): void
    {
        [, $placeId, $diagramId] = $this->lockFixture();
        $diagrams = $this->diagrams($this->pdo);
        $this->assertSame($placeId, $diagrams->placeIdOf($diagramId));
        $this->assertNull($diagrams->placeIdOf($diagramId + 1000));
        $this->assertTrue($diagrams->inLockedPlace($diagramId, $placeId));
        $this->assertFalse($diagrams->inLockedPlace($diagramId, $placeId + 1000));
        $this->assertFalse($diagrams->inLockedPlace($diagramId + 1000, $placeId));
    }
}
