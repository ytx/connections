<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Definitions\GenericCatalog;
use App\Http\Request;
use App\Http\Response;
use Tests\TestHost;

/** ケーブルの線を「直接つなぐに変える」（POST /items/{id}/bypass） */
final class BypassEndpointTest extends PlaceCase
{
    private const ITEM_MESSAGE = 'ポートが 2 個で、つながっているケーブルを選んでください';
    private const SAME_ITEM_MESSAGE = '同じ実物のポートどうしは、ケーブルをはさんでつないでください';

    /** @var array{id:int, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, cookies:array<string,string>} */
    private array $b;
    /** @var array<string,mixed> */
    private array $place;
    /** @var array{id:int, ports:list<int>} HDMI メス 2 個 */
    private array $tv;
    /** @var array{id:int, ports:list<int>} HDMI メス */
    private array $monitor;
    /** @var array<string,mixed> */
    private array $t;
    /** @var array<string,mixed> */
    private array $m;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
        $c = $this->a['cookies'];
        $this->place = $this->place($c);
        $this->tv = $this->definitionWith($c, 'device', [['hdmi', 'female'], ['hdmi', 'female']], 'テレビ');
        $this->monitor = $this->definitionWith($c, 'device', [['hdmi', 'female']], 'モニタ');
        $this->t = $this->item($c, $this->place['id'], $this->tv['id']);
        $this->m = $this->item($c, $this->place['id'], $this->monitor['id'], ['x' => 300]);
        (new GenericCatalog($this->pdo, $this->definitionsRepo()))->sync();
    }

    /** テレビの 1 個目とモニタを、自動のケーブルでつなぐ（汎用の HDMI ケーブルの写し） @return array<string,mixed> ケーブルの実物 */
    private function autoCable(): array
    {
        $res = $this->call('POST', "/places/{$this->place['id']}/connections", [
            'a' => ['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]],
            'b' => ['item_id' => $this->m['id'], 'port_id' => $this->monitor['ports'][0]],
            'via' => ['auto' => true, 'x' => 150, 'y' => 40],
            'diagram_id' => $this->wholeOf($this->place['id']),
        ], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNotNull($res->body['item']);
        return $res->body['item'];
    }

    /** @param array<string,string>|null $cookies */
    private function bypass(int $itemId, ?array $cookies = null, string $raw = ''): Response
    {
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        return $this->kernel->handle(new Request('POST', "/items/$itemId/bypass", [], $headers, $raw, $cookies ?? $this->a['cookies']));
    }

    private function exists(int $itemId): bool
    {
        $st = $this->pdo->prepare('SELECT 1 FROM items WHERE id = ?');
        $st->execute([$itemId]);
        return $st->fetchColumn() !== false;
    }

    /** @return list<int> 実物が載っている図の id */
    private function diagramsOf(int $itemId): array
    {
        $st = $this->pdo->prepare('SELECT diagram_id FROM diagram_items WHERE item_id = ? ORDER BY diagram_id');
        $st->execute([$itemId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
    }

    private function touching(int $itemId): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM connections WHERE a_item_id = ? OR b_item_id = ?');
        $st->execute([$itemId, $itemId]);
        return (int) $st->fetchColumn();
    }

    /** @param array<string,mixed> $over */
    private function rename(int $itemId, array $over): void
    {
        $res = $this->call('PUT', "/items/$itemId", array_replace(['name' => null, 'cable_length_cm' => null], $over), $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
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

    private function assertItemInvalid(Response $res, string $message): void
    {
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['item' => $message], $res->body['error']['fields']);
    }

    /** 両隣（テレビの 1 個目とモニタ）が直接つながった 1 件 @param array<string,mixed> $body */
    private function assertDirect(array $body): void
    {
        $this->assertSame(['connections', 'removed_item_id'], array_keys($body));
        $this->assertCount(1, $body['connections']);
        $c = $body['connections'][0];
        // ケーブルの 1 つ目の結線の相手が a、2 つ目の相手が b
        $this->assertSame(['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]], $c['a']);
        $this->assertSame(['item_id' => $this->m['id'], 'port_id' => $this->monitor['ports'][0]], $c['b']);
        // 警告は、いまの端子から（HDMI メスどうし）
        $this->assertSame('gender', $c['warning']);
        $this->assertSame([$c], $this->graph($this->a['cookies'], $this->place['id'])['connections']);
    }

    public function testGenericCableWithoutOverridesIsRemoved(): void
    {
        $cable = $this->autoCable();
        $desk = $this->diagram($this->place['id'], '机');
        $this->onDiagram($desk, $cable['id'], 5, 6);
        $this->assertSame([$this->wholeOf($this->place['id']), $desk], $this->diagramsOf($cable['id']));

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertDirect($res->body);
        $this->assertSame($cable['id'], $res->body['removed_item_id']);
        $this->assertFalse($this->exists($cable['id']));
        $this->assertSame([], $this->diagramsOf($cable['id']));
        $this->assertSame(1, $this->rows('connections'));
    }

    public function testEmptyObjectBodyIsAccepted(): void
    {
        $cable = $this->autoCable();
        $res = $this->bypass($cable['id'], null, '{}');
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($cable['id'], $res->body['removed_item_id']);
    }

    public function testBodyWithKeysIsRejected(): void
    {
        $cable = $this->autoCable();
        $before = $this->snapshot();
        $res = $this->bypass($cable['id'], null, '{"item_id":1}');
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['body' => '知らない項目があります'], $res->body['error']['fields']);
        $this->assertSame($before, $this->snapshot());
    }

    public function testNamedCableStays(): void
    {
        $cable = $this->autoCable();
        $this->rename($cable['id'], ['name' => '居間の HDMI']);
        $diagrams = $this->diagramsOf($cable['id']);

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertDirect($res->body);
        $this->assertNull($res->body['removed_item_id']);
        $this->assertTrue($this->exists($cable['id']));
        $this->assertSame(0, $this->touching($cable['id']));
        $this->assertSame($diagrams, $this->diagramsOf($cable['id']));
        $this->assertNotSame([], $diagrams);
    }

    public function testCableWithLengthOnlyStays(): void
    {
        $cable = $this->autoCable();
        $this->rename($cable['id'], ['cable_length_cm' => 150]);

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNull($res->body['removed_item_id']);
        $this->assertTrue($this->exists($cable['id']));
        $this->assertSame(0, $this->touching($cable['id']));
    }

    public function testOwnCableStays(): void
    {
        $own = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']], '自分の HDMI ケーブル');
        $k = $this->item($this->a['cookies'], $this->place['id'], $own['id']);
        $res = $this->connect($this->a['cookies'], $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]], ['item_id' => $k['id']]);
        $this->assertSame(201, $res->status);

        $res = $this->bypass($k['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertDirect($res->body);
        $this->assertNull($res->body['removed_item_id']);
        $this->assertTrue($this->exists($k['id']));
        $this->assertSame([$this->wholeOf($this->place['id'])], $this->diagramsOf($k['id']));
    }

    public function testEditedCopyOfGenericIsRemoved(): void
    {
        $cable = $this->autoCable();
        // 写しを直す（取り込み元は汎用のまま）
        $this->pdo->prepare('UPDATE definitions SET name = ?, version = version + 1 WHERE id = ?')->execute(['自分好みの HDMI', $cable['definition_id']]);

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($cable['id'], $res->body['removed_item_id']);
        $this->assertFalse($this->exists($cable['id']));
    }

    public function testCopyOfHiddenGenericIsStillGeneric(): void
    {
        $cable = $this->autoCable();
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE generic_key IS NOT NULL')->execute(['2026-01-01 00:00:00']);

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($cable['id'], $res->body['removed_item_id']);
    }

    public function testCopyWithoutSourceStays(): void
    {
        // 取り込み元が消されて source_definition_id が NULL になった写しは、汎用ではない
        $cable = $this->autoCable();
        $this->pdo->prepare('UPDATE definitions SET source_definition_id = NULL, source_version = NULL WHERE id = ?')->execute([$cable['definition_id']]);

        $res = $this->bypass($cable['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertNull($res->body['removed_item_id']);
        $this->assertTrue($this->exists($cable['id']));
    }

    public function testHalfConnectedCableIsRejected(): void
    {
        $own = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male']], '自分の HDMI ケーブル');
        $k = $this->item($this->a['cookies'], $this->place['id'], $own['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$this->t['id'], $this->tv['ports'][0]], [$k['id'], $own['ports'][0]])->status);
        $before = $this->snapshot();

        $this->assertItemInvalid($this->bypass($k['id']), self::ITEM_MESSAGE);
        $this->assertSame($before, $this->snapshot());
    }

    public function testThreePortCableIsRejected(): void
    {
        $split = $this->definitionWith($this->a['cookies'], 'cable', [['hdmi', 'male'], ['hdmi', 'male'], ['hdmi', 'male']], '分岐ケーブル');
        $k = $this->item($this->a['cookies'], $this->place['id'], $split['id']);
        $insert = $this->pdo->prepare(
            'INSERT INTO connections (place_id, a_item_id, a_port_id, b_item_id, b_port_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        $insert->execute([$this->place['id'], $this->t['id'], $this->tv['ports'][0], $k['id'], $split['ports'][0], '2026-01-01 00:00:00']);
        $insert->execute([$this->place['id'], $k['id'], $split['ports'][1], $this->m['id'], $this->monitor['ports'][0], '2026-01-01 00:00:00']);
        $before = $this->snapshot();

        $this->assertItemInvalid($this->bypass($k['id']), self::ITEM_MESSAGE);
        $this->assertSame($before, $this->snapshot());
    }

    public function testDeviceIsRejected(): void
    {
        $this->autoCable();
        $before = $this->snapshot();
        $this->assertItemInvalid($this->bypass($this->t['id']), self::ITEM_MESSAGE);
        $this->assertSame($before, $this->snapshot());
    }

    public function testSameNeighbourIsRejected(): void
    {
        // テレビの 2 つの端子を、自動のケーブルでつなぐ
        $res = $this->call('POST', "/places/{$this->place['id']}/connections", [
            'a' => ['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]],
            'b' => ['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][1]],
            'via' => ['auto' => true, 'x' => 0, 'y' => 0],
            'diagram_id' => $this->wholeOf($this->place['id']),
        ], $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $before = $this->snapshot();

        $this->assertItemInvalid($this->bypass($res->body['item']['id']), self::SAME_ITEM_MESSAGE);
        $this->assertSame($before, $this->snapshot());
    }

    public function testOthersAndMissingAreNotFound(): void
    {
        $cable = $this->autoCable();
        $before = $this->snapshot();
        $this->assertError($this->bypass($cable['id'], $this->b['cookies']), 404, 'NOT_FOUND');
        // 本文に誤りがあっても、持ち主でなければ 404（本文を読む前に確かめる）
        $this->assertError($this->bypass($cable['id'], $this->b['cookies'], '{"x":1}'), 404, 'NOT_FOUND');
        $this->assertError($this->bypass(999999), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->snapshot());
    }
}
