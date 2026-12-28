<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\DiagramLines;
use App\Places\Diagrams;
use App\Places\Places;

/** 結線図の線のずれ（PUT /diagrams/{id}/lines と、graph の diagram_lines） */
final class DiagramLinesTest extends PlaceCase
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

    /**
     * 場所に、結線を 2 本作る（テレビ 1 台に、スティック 2 本をつなぐ）
     *
     * @param array<string,string> $cookies
     * @return list<int> 結線の id
     */
    private function twoConnections(array $cookies, int $placeId): array
    {
        $tv = $this->definitionWith($cookies, 'device', [['hdmi', 'female'], ['hdmi', 'female']], 'テレビ');
        $stick = $this->definitionWith($cookies, 'device', [['hdmi', 'male']], 'スティック');
        $t = $this->item($cookies, $placeId, $tv['id']);
        $ids = [];
        foreach ([0, 1] as $k) {
            $s = $this->item($cookies, $placeId, $stick['id']);
            $res = $this->connect($cookies, $placeId, [$t['id'], $tv['ports'][$k]], [$s['id'], $stick['ports'][0]]);
            $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
            $ids[] = $res->body['connections'][0]['id'];
        }
        return $ids;
    }

    /**
     * 場所、「全体」の図、結線 2 本
     *
     * @return array{place:int, diagram:int, c1:int, c2:int}
     */
    private function fixture(): array
    {
        $place = $this->place($this->a['cookies'])['id'];
        [$c1, $c2] = $this->twoConnections($this->a['cookies'], $place);
        return ['place' => $place, 'diagram' => $this->wholeOf($place), 'c1' => $c1, 'c2' => $c2];
    }

    /** @param array<string,mixed>|null $body */
    private function put(int $diagramId, ?array $body, ?array $cookies = null): \App\Http\Response
    {
        return $this->call('PUT', "/diagrams/$diagramId/lines", $body, $cookies ?? $this->a['cookies']);
    }

    /** @return list<array<string,mixed>> */
    private function allRows(): array
    {
        return $this->pdo->query('SELECT * FROM diagram_lines ORDER BY diagram_id, connection_id')->fetchAll(\PDO::FETCH_ASSOC);
    }

    /** @return list<array{diagram_id:int, connection_id:int, dx:int}> */
    private function linesOf(int $placeId): array
    {
        return $this->graph($this->a['cookies'], $placeId)['diagram_lines'];
    }

    private function assertOk(\App\Http\Response $res): void
    {
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['ok' => true], $res->body);
    }

    public function testSavesAndReturnsInGraph(): void
    {
        $f = $this->fixture();
        $second = $this->diagram($f['place'], '書斎');
        $this->assertSame([], $this->linesOf($f['place']));
        $this->assertOk($this->put($f['diagram'], ['lines' => [
            ['connection_id' => $f['c2'], 'dx' => -16],
            ['connection_id' => $f['c1'], 'dx' => 32],
        ]]));
        $this->assertOk($this->put($second, ['lines' => [['connection_id' => $f['c1'], 'dx' => 8]]]));
        // diagram_id、connection_id の順
        $this->assertSame([
            ['diagram_id' => $f['diagram'], 'connection_id' => $f['c1'], 'dx' => 32],
            ['diagram_id' => $f['diagram'], 'connection_id' => $f['c2'], 'dx' => -16],
            ['diagram_id' => $second, 'connection_id' => $f['c1'], 'dx' => 8],
        ], $this->linesOf($f['place']));
        // ほかの場所の graph には出ない
        $other = $this->place($this->a['cookies'], '実家')['id'];
        $this->assertSame([], $this->linesOf($other));
    }

    public function testOverwritesSameLine(): void
    {
        $f = $this->fixture();
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 16]]]));
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 24]]]));
        $this->assertSame([['diagram_id' => $f['diagram'], 'connection_id' => $f['c1'], 'dx' => 24]], $this->linesOf($f['place']));
    }

    public function testZeroDeletesRow(): void
    {
        $f = $this->fixture();
        $this->assertOk($this->put($f['diagram'], ['lines' => [
            ['connection_id' => $f['c1'], 'dx' => 16],
            ['connection_id' => $f['c2'], 'dx' => 8],
        ]]));
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 0]]]));
        $this->assertSame([['diagram_id' => $f['diagram'], 'connection_id' => $f['c2'], 'dx' => 8]], $this->linesOf($f['place']));
        // 無い行に 0 でも 200
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 0]]]));
        // 0 と 0 でない行が混ざってもよい
        $this->assertOk($this->put($f['diagram'], ['lines' => [
            ['connection_id' => $f['c1'], 'dx' => 4],
            ['connection_id' => $f['c2'], 'dx' => 0],
        ]]));
        $this->assertSame([['diagram_id' => $f['diagram'], 'connection_id' => $f['c1'], 'dx' => 4]], $this->linesOf($f['place']));
    }

    public function testAcceptsTheEdges(): void
    {
        $f = $this->fixture();
        $this->assertOk($this->put($f['diagram'], ['lines' => [
            ['connection_id' => $f['c1'], 'dx' => 2000],
            ['connection_id' => $f['c2'], 'dx' => -2000],
        ]]));
        $this->assertSame([2000, -2000], array_column($this->linesOf($f['place']), 'dx'));
    }

    public function testRejectsOutOfRange(): void
    {
        $f = $this->fixture();
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 16]]]));
        $before = $this->allRows();
        foreach ([2001, -2001, 1.5, '8'] as $bad) {
            $res = $this->put($f['diagram'], ['lines' => [
                ['connection_id' => $f['c2'], 'dx' => 8],
                ['connection_id' => $f['c1'], 'dx' => $bad],
            ]]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['lines'], array_keys($res->body['error']['fields']), var_export($bad, true));
            $this->assertSame($before, $this->allRows(), var_export($bad, true));
        }
    }

    public function testRejectsConnectionOfOtherPlace(): void
    {
        $f = $this->fixture();
        $other = $this->place($this->a['cookies'], '実家')['id'];
        [$far] = $this->twoConnections($this->a['cookies'], $other);
        $bPlace = $this->place($this->b['cookies'])['id'];
        [$theirs] = $this->twoConnections($this->b['cookies'], $bPlace);
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 16]]]));
        $before = $this->allRows();

        foreach (['自分の別の場所の結線' => $far, 'ほかの人の結線' => $theirs, '無い id' => 999999] as $label => $bad) {
            $res = $this->put($f['diagram'], ['lines' => [
                ['connection_id' => $f['c2'], 'dx' => 8],
                ['connection_id' => $f['c1'], 'dx' => 0],
                ['connection_id' => $bad, 'dx' => 8],
            ]]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['lines' => DiagramLines::NOT_IN_PLACE_MESSAGE], $res->body['error']['fields'], $label);
            // 同じ本文のほかの行も、入らない・消えない
            $this->assertSame($before, $this->allRows(), $label);
        }
    }

    public function testOthersDiagramIs404(): void
    {
        $f = $this->fixture();
        $bPlace = $this->place($this->b['cookies'])['id'];
        $theirs = $this->wholeOf($bPlace);
        [$theirConnection] = $this->twoConnections($this->b['cookies'], $bPlace);
        $this->assertError($this->put($theirs, ['lines' => [['connection_id' => $theirConnection, 'dx' => 8]]]), 404, 'NOT_FOUND');
        // 誤った本文でも 404（持ち主を先に確かめる）
        $this->assertError($this->put($theirs, ['lines' => []]), 404, 'NOT_FOUND');
        $this->assertError($this->put(999999, ['lines' => [['connection_id' => $f['c1'], 'dx' => 8]]]), 404, 'NOT_FOUND');
        foreach (['abc', '0', '01'] as $bad) {
            $this->assertError($this->call('PUT', "/diagrams/$bad/lines", ['lines' => [['connection_id' => $f['c1'], 'dx' => 8]]], $this->a['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame([], $this->allRows());
        // ログインしていなければ 401
        $this->assertError($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 8]]], []), 401, 'UNAUTHENTICATED');
    }

    /** @return array<string, array{0:\Closure(int $c1, int $c2): array<string,mixed>, 1:string}> 本文を作る関数、誤りの欄 */
    public static function unknownKeys(): array
    {
        return [
            '一番上の段に知らないキー' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => $c1, 'dx' => 8]], 'diagram_id' => 1], 'body'],
            '行に知らないキー' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => $c1, 'dx' => 8, 'dy' => 0]]], 'lines'],
            '行に dx が無い' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => $c1]]], 'lines'],
            '行に connection_id が無い' => [static fn (int $c1, int $c2): array => ['lines' => [['dx' => 8]]], 'lines'],
            'lines が無い' => [static fn (int $c1, int $c2): array => [], 'lines'],
            'lines がオブジェクト' => [static fn (int $c1, int $c2): array => ['lines' => ['connection_id' => $c1, 'dx' => 8]], 'lines'],
            '行が配列でない' => [static fn (int $c1, int $c2): array => ['lines' => [$c1]], 'lines'],
            'connection_id が文字' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => (string) $c1, 'dx' => 8]]], 'lines'],
            'connection_id が 0' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => 0, 'dx' => 8]]], 'lines'],
            '同じ結線が 2 回' => [static fn (int $c1, int $c2): array => ['lines' => [['connection_id' => $c1, 'dx' => 8], ['connection_id' => $c1, 'dx' => 16]]], 'lines'],
        ];
    }

    /** @param \Closure(int, int): array<string,mixed> $body */
    #[\PHPUnit\Framework\Attributes\DataProvider('unknownKeys')]
    public function testUnknownKeysAre422(\Closure $body, string $field): void
    {
        $f = $this->fixture();
        $res = $this->put($f['diagram'], $body($f['c1'], $f['c2']));
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame([$field], array_keys($res->body['error']['fields']));
        $this->assertSame([], $this->allRows());
    }

    public function testEmptyAndTooManyAre422(): void
    {
        $f = $this->fixture();
        $tooMany = array_map(static fn (int $n): array => ['connection_id' => $n, 'dx' => 8], range(1, 301));
        foreach (['0 個' => [], '301 個' => $tooMany] as $label => $lines) {
            $res = $this->put($f['diagram'], ['lines' => $lines]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['lines'], array_keys($res->body['error']['fields']), $label);
        }
        $this->assertSame([], $this->allRows());
    }

    public function testRowGoesWhenConnectionDeleted(): void
    {
        $f = $this->fixture();
        $this->assertOk($this->put($f['diagram'], ['lines' => [
            ['connection_id' => $f['c1'], 'dx' => 16],
            ['connection_id' => $f['c2'], 'dx' => 8],
        ]]));
        $this->assertSame(200, $this->call('DELETE', "/connections/{$f['c1']}", null, $this->a['cookies'])->status);
        $this->assertSame([['diagram_id' => $f['diagram'], 'connection_id' => $f['c2'], 'dx' => 8]], $this->linesOf($f['place']));
    }

    public function testRowGoesWhenDiagramDeleted(): void
    {
        $f = $this->fixture();
        $second = $this->diagram($f['place'], '書斎');
        $this->assertOk($this->put($f['diagram'], ['lines' => [['connection_id' => $f['c1'], 'dx' => 16]]]));
        $this->assertOk($this->put($second, ['lines' => [['connection_id' => $f['c1'], 'dx' => 8]]]));
        $this->assertSame(200, $this->call('DELETE', "/diagrams/$second", null, $this->a['cookies'])->status);
        $this->assertSame([['diagram_id' => $f['diagram'], 'connection_id' => $f['c1'], 'dx' => 16]], $this->linesOf($f['place']));
    }

    /**
     * 1 本目の接続が場所の行を押さえたまま、2 本目の接続で DiagramLines::save を呼ぶ。
     * 2 本目は、トランザクションの最初の文（場所の行の FOR UPDATE）で待って時間切れ（1205）になり、
     * その前に、書き込む文やロックの文を送っていないこと（DiagramItemEndpointTest と同じ確かめ）
     */
    public function testSaveLocksPlaceFirst(): void
    {
        $f = $this->fixture();
        $second = RecordingPdo::open();
        $second->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $places = new Places($second, $this->clock->closure());
        $repo = new DiagramLines($second, $places, new Diagrams($second, $this->clock->closure(), $places));

        $this->pdo->beginTransaction();
        $this->pdo->prepare('SELECT id FROM places WHERE id = ? FOR UPDATE')->execute([$f['place']]);
        $second->sqls = [];
        try {
            $repo->save($f['diagram'], $this->a['id'], [['connection_id' => $f['c1'], 'dx' => 8]]);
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
        $this->pdo->rollBack();
        $this->assertSame([], $this->allRows());
        $this->assertFalse($second->inTransaction());
    }
}
