<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Places\AutoCable;

/** 線を引いたとき（via が auto）、合う汎用のケーブルを、サーバが選んではさむ */
final class AutoCableEndpointTest extends PlaceCase
{
    private const NO_CABLE_MESSAGE = '合う汎用のケーブルがありません。線を引かずに、自分のケーブルを置いてからつないでください';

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
    }

    private function syncGeneric(): void
    {
        (new GenericCatalog($this->pdo, $this->definitionsRepo()))->sync();
    }

    private function genericId(string $key): int
    {
        $st = $this->pdo->prepare('SELECT id FROM definitions WHERE generic_key = ?');
        $st->execute([$key]);
        return (int) $st->fetchColumn();
    }

    /** 持ち主の定義の行の数（写しが増えたかを見る） */
    private function ownDefinitions(int $ownerId): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ?');
        $st->execute([$ownerId]);
        return (int) $st->fetchColumn();
    }

    /** @return list<int> 持ち主の定義のうち、取り込み元がその定義のもの（古い順） */
    private function copiesOf(int $ownerId, int $sourceId): array
    {
        $st = $this->pdo->prepare('SELECT id FROM definitions WHERE owner_id = ? AND source_definition_id = ? ORDER BY id');
        $st->execute([$ownerId, $sourceId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
    }

    /**
     * via を auto にして、結線を作るリクエストを送る
     *
     * @param array{0:int,1:int} $a
     * @param array{0:int,1:int} $b
     * @param array<string,mixed>|null $over 本文の値（diagram_id を消すときは、キーに null ではなく 'unset'）
     * @param array<string,string>|null $cookies
     */
    private function auto(array $a, array $b, ?array $over = null, ?array $cookies = null, int $x = 150, int $y = 40): \App\Http\Response
    {
        $body = [
            'a' => ['item_id' => $a[0], 'port_id' => $a[1]],
            'b' => ['item_id' => $b[0], 'port_id' => $b[1]],
            'via' => ['auto' => true, 'x' => $x, 'y' => $y],
            'diagram_id' => $this->wholeOf($this->place['id']),
        ];
        foreach ($over ?? [] as $k => $v) {
            if ($v === 'unset') {
                unset($body[$k]);
            } else {
                $body[$k] = $v;
            }
        }
        return $this->call('POST', "/places/{$this->place['id']}/connections", $body, $cookies ?? $this->a['cookies']);
    }

    /** テレビの 1 個目の HDMI と、モニタの HDMI @return array{0:array{0:int,1:int},1:array{0:int,1:int}} */
    private function tvMonitor(): array
    {
        return [[$this->t['id'], $this->tv['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]]];
    }

    /** @param array<string,string> $fields */
    private function assertInvalid(\App\Http\Response $res, array $fields): void
    {
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame($fields, $res->body['error']['fields']);
    }

    public function testHdmiFemalesGetACopyOfTheGenericHdmiCable(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        $diagram = $this->diagram($this->place['id'], '机');
        $before = $this->ownDefinitions($this->a['id']);

        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b, ['diagram_id' => $diagram]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['connections', 'item', 'definition'], array_keys($res->body));

        // 写しが自分の定義に 1 つでき、取り込み元は汎用の HDMI ケーブル
        $copies = $this->copiesOf($this->a['id'], $generic);
        $this->assertCount(1, $copies);
        $this->assertSame($before + 1, $this->ownDefinitions($this->a['id']));
        $copy = $this->definitionsRepo()->find($copies[0]);
        $this->assertSame('cable', $copy['kind']);
        $this->assertFalse($copy['generic']);

        $item = $res->body['item'];
        $this->assertSame($copies[0], $item['definition_id']);
        $this->assertNull($item['name']);
        $this->assertNull($item['cable_length_cm']);
        $this->assertSame($copies[0], $res->body['definition']['id']);
        $this->assertSame('cable', $res->body['definition']['kind']);

        // ケーブルをはさんだ 2 件。作った実物は、送った図に、via の位置で載る
        $this->assertCount(2, $res->body['connections']);
        [$first, $second] = $res->body['connections'];
        $this->assertSame(['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]], $first['a']);
        $this->assertSame($item['id'], $first['b']['item_id']);
        $this->assertSame($item['id'], $second['a']['item_id']);
        $this->assertSame(['item_id' => $this->m['id'], 'port_id' => $this->monitor['ports'][0]], $second['b']);
        $this->assertNull($first['warning']);
        $this->assertNull($second['warning']);
        $this->assertSame([150, 40], $this->positionOn($diagram, $item['id']));
        $this->assertNull($this->positionOn($this->wholeOf($this->place['id']), $item['id']));

        // もう 1 組つなぐ：写しは増えず、実物が 1 つ増える
        $m2 = $this->item($this->a['cookies'], $this->place['id'], $this->monitor['id']);
        $items = $this->rows('items');
        $again = $this->auto([$this->t['id'], $this->tv['ports'][1]], [$m2['id'], $this->monitor['ports'][0]]);
        $this->assertSame(201, $again->status, json_encode($again->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($copies, $this->copiesOf($this->a['id'], $generic));
        $this->assertSame($items + 1, $this->rows('items'));
        $this->assertSame($copies[0], $again->body['item']['definition_id']);
        $this->assertNotSame($item['id'], $again->body['item']['id']);
    }

    public function testMatchingPortsAreConnectedDirectly(): void
    {
        $this->syncGeneric();
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $s = $this->item($this->a['cookies'], $this->place['id'], $stick['id']);
        $before = $this->ownDefinitions($this->a['id']);
        $items = $this->rows('items');

        $res = $this->auto([$s['id'], $stick['ports'][0]], [$this->t['id'], $this->tv['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(1, $res->body['connections']);
        $this->assertSame(['item_id' => $s['id'], 'port_id' => $stick['ports'][0]], $res->body['connections'][0]['a']);
        $this->assertSame(['item_id' => $this->t['id'], 'port_id' => $this->tv['ports'][0]], $res->body['connections'][0]['b']);
        $this->assertNull($res->body['connections'][0]['warning']);
        $this->assertNull($res->body['item']);
        $this->assertNull($res->body['definition']);
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
        $this->assertSame($items, $this->rows('items'));
    }

    public function testNoMatchingCableIsDirectWithAWarning(): void
    {
        $this->syncGeneric();
        $old = $this->definitionWith($this->a['cookies'], 'device', [['vga', 'female']], '古いモニタ');
        $o = $this->item($this->a['cookies'], $this->place['id'], $old['id']);
        $before = $this->ownDefinitions($this->a['id']);

        $res = $this->auto([$o['id'], $old['ports'][0]], [$this->t['id'], $this->tv['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(1, $res->body['connections']);
        $this->assertSame('shape', $res->body['connections'][0]['warning']);
        $this->assertNull($res->body['item']);
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
    }

    public function testSameItemGetsACable(): void
    {
        $this->syncGeneric();
        $res = $this->auto([$this->t['id'], $this->tv['ports'][0]], [$this->t['id'], $this->tv['ports'][1]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(2, $res->body['connections']);
        $this->assertSame($this->copiesOf($this->a['id'], $this->genericId('cable-hdmi')), [$res->body['item']['definition_id']]);
    }

    public function testSameItemWithoutAMatchingCableIs422(): void
    {
        $this->syncGeneric();
        $odd = $this->definitionWith($this->a['cookies'], 'device', [['vga', 'female'], ['hdmi', 'female']], '変な機器');
        $o = $this->item($this->a['cookies'], $this->place['id'], $odd['id']);
        $before = [$this->ownDefinitions($this->a['id']), $this->rows('items'), $this->rows('connections')];
        $this->assertSame(self::NO_CABLE_MESSAGE, AutoCable::NO_CABLE_MESSAGE);

        $res = $this->auto([$o['id'], $odd['ports'][0]], [$o['id'], $odd['ports'][1]]);
        $this->assertInvalid($res, ['b' => self::NO_CABLE_MESSAGE]);
        $this->assertSame($before, [$this->ownDefinitions($this->a['id']), $this->rows('items'), $this->rows('connections')]);
    }

    public function testCopyWithThreePortsIsNotReused(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        [$a, $b] = $this->tvMonitor();
        $this->assertSame(201, $this->auto($a, $b)->status);
        [$copy] = $this->copiesOf($this->a['id'], $generic);
        $this->pdo->prepare(
            "INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, direction, position)
             VALUES (?, 'ffffffffffffffff', '分岐', 'hdmi', 'male', '', 'none', 9)"
        )->execute([$copy]);

        $m2 = $this->item($this->a['cookies'], $this->place['id'], $this->monitor['id']);
        $res = $this->auto([$this->t['id'], $this->tv['ports'][1]], [$m2['id'], $this->monitor['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copies = $this->copiesOf($this->a['id'], $generic);
        $this->assertCount(2, $copies);
        $this->assertSame($copies[1], $res->body['item']['definition_id']);
    }

    public function testOldestFittingCopyIsUsed(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        $repo = $this->definitionsRepo();
        $older = $repo->createCopy($this->a['id'], $generic);
        $repo->createCopy($this->a['id'], $generic);
        $before = $this->ownDefinitions($this->a['id']);

        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($older, $res->body['item']['definition_id']);
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
    }

    /**
     * 1 本目の線で写しを作り、テレビの 2 個目の HDMI と新しいモニタの間に、2 本目を引く
     *
     * @return array{0:int, 1:\App\Http\Response} 1 本目の写しの id と、2 本目の応答
     */
    private function secondLineAfter(\Closure $changeCopy): array
    {
        [$a, $b] = $this->tvMonitor();
        $this->assertSame(201, $this->auto($a, $b)->status);
        [$copy] = $this->copiesOf($this->a['id'], $this->genericId('cable-hdmi'));
        $changeCopy($copy);
        $m2 = $this->item($this->a['cookies'], $this->place['id'], $this->monitor['id']);
        $res = $this->auto([$this->t['id'], $this->tv['ports'][1]], [$m2['id'], $this->monitor['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return [$copy, $res];
    }

    /** @param array{connections:list<array<string,mixed>>} $body */
    private function assertNoWarnings(array $body): void
    {
        $this->assertCount(2, $body['connections']);
        $this->assertSame([null, null], array_column($body['connections'], 'warning'));
    }

    public function testCopyWithChangedPortShapeIsNotReused(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        [$old, $res] = $this->secondLineAfter(function (int $copy): void {
            // 写しの片方を mini HDMI にした
            $this->pdo->prepare("UPDATE definition_ports SET shape = 'hdmi-mini' WHERE id = ?")->execute([$this->portRowIds($copy)[1]]);
        });
        $copies = $this->copiesOf($this->a['id'], $generic);
        $this->assertCount(2, $copies);
        $this->assertSame($old, $copies[0]);
        $this->assertSame($copies[1], $res->body['item']['definition_id']);
        $this->assertNoWarnings($res->body);
    }

    public function testCopyWithChangedGenderIsNotReused(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        [, $res] = $this->secondLineAfter(function (int $copy): void {
            $this->pdo->prepare("UPDATE definition_ports SET gender = 'female' WHERE id = ?")->execute([$this->portRowIds($copy)[0]]);
        });
        $copies = $this->copiesOf($this->a['id'], $generic);
        $this->assertCount(2, $copies);
        $this->assertSame($copies[1], $res->body['item']['definition_id']);
        $this->assertNoWarnings($res->body);
    }

    public function testCopyOfAnOlderGenericIsNotReusedAfterSync(): void
    {
        // 一覧の古い版では、HDMI ケーブルの片方が mini HDMI だった。その写しを持っている
        $entries = GenericCatalog::entries();
        foreach ($entries as $i => $e) {
            if ($e['key'] === 'cable-hdmi') {
                $entries[$i]['input']['ports'][1]['shape'] = 'hdmi-mini';
            }
        }
        (new GenericCatalog($this->pdo, $this->definitionsRepo(), fn (): array => $entries))->sync();
        $generic = $this->genericId('cable-hdmi');
        $old = $this->definitionsRepo()->createCopy($this->a['id'], $generic);

        // 一覧が直され、汎用の定義の端子が両方 HDMI になった。写しには、まだ反映していない
        $this->syncGeneric();
        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copies = $this->copiesOf($this->a['id'], $generic);
        $this->assertCount(2, $copies);
        $this->assertSame($old, $copies[0]);
        $this->assertSame($copies[1], $res->body['item']['definition_id']);
        $this->assertNoWarnings($res->body);
    }

    public function testCopyWithOnlyNameAndLengthChangedIsReused(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        [$copy, $res] = $this->secondLineAfter(function (int $copy): void {
            $this->pdo->prepare("UPDATE definitions SET name = '居間の HDMI', cable_length_cm = 200 WHERE id = ?")->execute([$copy]);
            $this->pdo->prepare("UPDATE definition_ports SET label = '片方', direction = 'out' WHERE id = ?")->execute([$this->portRowIds($copy)[0]]);
        });
        $this->assertSame([$copy], $this->copiesOf($this->a['id'], $generic));
        $this->assertSame($copy, $res->body['item']['definition_id']);
    }

    public function testCopyWithSwappedPortsIsReused(): void
    {
        // 汎用のケーブルの両端が違う形のもの（USB-C と USB-A）で、写しのポートの並びを入れ替える
        $this->syncGeneric();
        $pc = $this->definitionWith($this->a['cookies'], 'device', [['usb-c', 'female']], 'PC');
        $hub = $this->definitionWith($this->a['cookies'], 'device', [['usb-a', 'female']], 'ハブ');
        $p = $this->item($this->a['cookies'], $this->place['id'], $pc['id']);
        $h = $this->item($this->a['cookies'], $this->place['id'], $hub['id']);
        $res = $this->auto([$p['id'], $pc['ports'][0]], [$h['id'], $hub['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copy = $res->body['item']['definition_id'];
        $source = $this->definitionsRepo()->find($copy)['source_definition_id'] ?? null;
        $this->assertIsInt($source);
        [$first, $second] = $this->portRowIds($copy);
        $this->pdo->prepare('UPDATE definition_ports SET position = ? WHERE id = ?')->execute([1, $first]);
        $this->pdo->prepare('UPDATE definition_ports SET position = ? WHERE id = ?')->execute([0, $second]);

        $p2 = $this->item($this->a['cookies'], $this->place['id'], $pc['id']);
        $h2 = $this->item($this->a['cookies'], $this->place['id'], $hub['id']);
        $res = $this->auto([$p2['id'], $pc['ports'][0]], [$h2['id'], $hub['ports'][0]]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $this->assertSame([$copy], $this->copiesOf($this->a['id'], $source));
    }

    public function testTooManyDefinitions(): void
    {
        $this->syncGeneric();
        $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, \'device\', \'\', \'\', \'Dock\', \'\', \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([Definitions::MAX_PER_OWNER - $this->ownDefinitions($this->a['id']), $this->a['id']]);
        $before = [$this->ownDefinitions($this->a['id']), $this->rows('items'), $this->rows('connections')];
        $this->assertSame(Definitions::MAX_PER_OWNER, $before[0]);

        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('定義は 500 個までです', $res->body['error']['message']);
        $this->assertSame($before, [$this->ownDefinitions($this->a['id']), $this->rows('items'), $this->rows('connections')]);
    }

    public function testDiagramIsRequired(): void
    {
        $this->syncGeneric();
        [$a, $b] = $this->tvMonitor();
        $this->assertInvalid($this->auto($a, $b, ['diagram_id' => 'unset']), ['diagram_id' => 'この場所の結線図を選んでください']);
        $this->assertInvalid($this->auto($a, $b, ['diagram_id' => null]), ['diagram_id' => 'この場所の結線図を選んでください']);

        $other = $this->place($this->a['cookies'], '実家');
        $res = $this->auto($a, $b, ['diagram_id' => $this->wholeOf($other['id'])]);
        $this->assertInvalid($res, ['diagram_id' => 'この場所の結線図を選んでください']);
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testWrongDiagramMakesNoCopy(): void
    {
        // 別の場所の図・無い図は、写しを作る前に断る
        $this->syncGeneric();
        [$a, $b] = $this->tvMonitor();
        $other = $this->place($this->a['cookies'], '実家');
        $before = $this->ownDefinitions($this->a['id']);
        foreach ([$this->wholeOf($other['id']), 999999] as $diagram) {
            $res = $this->auto($a, $b, ['diagram_id' => $diagram]);
            $this->assertInvalid($res, ['diagram_id' => 'この場所の結線図を選んでください']);
        }
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
        $this->assertSame([], $this->copiesOf($this->a['id'], $this->genericId('cable-hdmi')));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testWrongDiagramIsReportedBeforeTooManyDefinitions(): void
    {
        $this->syncGeneric();
        $this->pdo->prepare(
            'INSERT INTO definitions (owner_id, kind, maker, model, name, memo, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, \'device\', \'\', \'\', \'Dock\', \'\', \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([Definitions::MAX_PER_OWNER - $this->ownDefinitions($this->a['id']), $this->a['id']]);
        $other = $this->place($this->a['cookies'], '実家');

        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b, ['diagram_id' => $this->wholeOf($other['id'])]);
        $this->assertInvalid($res, ['diagram_id' => 'この場所の結線図を選んでください']);
        $this->assertSame(Definitions::MAX_PER_OWNER, $this->ownDefinitions($this->a['id']));
    }

    public function testTooManyItemsLeavesNoCableNorConnection(): void
    {
        $this->syncGeneric();
        // 実物を上限まで（いまの 2 個に、足りない分を DB に直接）
        $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, created_at, updated_at)
             WITH RECURSIVE seq (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?)
             SELECT ?, ?, \'2026-01-01 00:00:00\', \'2026-01-01 00:00:00\' FROM seq'
        )->execute([\App\Places\Items::MAX_PER_PLACE - $this->rows('items'), $this->place['id'], $this->monitor['id']]);
        $before = [$this->rows('items'), $this->rows('connections'), $this->rows('diagram_items')];
        $this->assertSame(\App\Places\Items::MAX_PER_PLACE, $before[0]);

        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所に置ける実物は 300 個までです', $res->body['error']['message']);
        $this->assertSame($before, [$this->rows('items'), $this->rows('connections'), $this->rows('diagram_items')]);
    }

    public function testViaShapeIsStrict(): void
    {
        $this->syncGeneric();
        [$a, $b] = $this->tvMonitor();
        $before = $this->ownDefinitions($this->a['id']);
        foreach ([
            ['auto' => false, 'x' => 0, 'y' => 0],
            ['auto' => 1, 'x' => 0, 'y' => 0],
            ['auto' => true, 'x' => 0, 'y' => 0, 'definition_id' => 1],
            ['auto' => true, 'x' => 0],
            ['auto' => true],
        ] as $via) {
            $this->assertInvalid($this->auto($a, $b, ['via' => $via]), ['via' => 'ポートが 2 個のケーブルを選んでください']);
        }
        $this->assertSame(0, $this->rows('connections'));
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
    }

    public function testTakenPortLeavesNoCableItem(): void
    {
        $this->syncGeneric();
        $stick = $this->definitionWith($this->a['cookies'], 'device', [['hdmi', 'male']], 'スティック');
        $s = $this->item($this->a['cookies'], $this->place['id'], $stick['id']);
        $this->assertSame(201, $this->connect($this->a['cookies'], $this->place['id'], [$s['id'], $stick['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]])->status);
        $before = [$this->rows('items'), $this->rows('connections'), $this->rows('diagram_items')];

        [$a, $b] = $this->tvMonitor();
        $this->assertError($this->auto($a, $b), 409, 'PORT_TAKEN');
        // ケーブルの道を通った（写しが 1 つできた）うえで、作りかけたケーブルの実物は巻き戻されて残らない
        $this->assertCount(1, $this->copiesOf($this->a['id'], $this->genericId('cable-hdmi')));
        $this->assertSame($before, [$this->rows('items'), $this->rows('connections'), $this->rows('diagram_items')]);
    }

    public function testOthersPlaceIsNotFoundAndMakesNoCopy(): void
    {
        $this->syncGeneric();
        [$a, $b] = $this->tvMonitor();
        $before = $this->ownDefinitions($this->b['id']);
        $this->assertError($this->auto($a, $b, null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->ownDefinitions($this->b['id']));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testOthersItemIsInvalidAndMakesNoCopy(): void
    {
        $this->syncGeneric();
        $theirs = $this->place($this->b['cookies'], 'b の家');
        $theirTv = $this->definitionWith($this->b['cookies'], 'device', [['hdmi', 'female']], 'b のテレビ');
        $bt = $this->item($this->b['cookies'], $theirs['id'], $theirTv['id']);
        $before = $this->ownDefinitions($this->a['id']);

        $res = $this->auto([$bt['id'], $theirTv['ports'][0]], [$this->m['id'], $this->monitor['ports'][0]]);
        $this->assertInvalid($res, ['a' => 'この場所の実物のポートを選んでください']);
        $this->assertSame($before, $this->ownDefinitions($this->a['id']));
        $this->assertSame(0, $this->rows('connections'));
    }

    public function testWithoutGenericDefinitionsIsDirect(): void
    {
        // 汎用の定義を合わせる前（一覧が空）なら、直接つなぐ
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL')->fetchColumn());
        [$a, $b] = $this->tvMonitor();
        $res = $this->auto($a, $b);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertCount(1, $res->body['connections']);
        $this->assertSame('gender', $res->body['connections'][0]['warning']);
        $this->assertNull($res->body['item']);
    }

    /** 実物の、図の上の位置。載っていなければ null @return array{0:int,1:int}|null */
    private function positionOn(int $diagramId, int $itemId): ?array
    {
        $st = $this->pdo->prepare('SELECT x, y FROM diagram_items WHERE diagram_id = ? AND item_id = ?');
        $st->execute([$diagramId, $itemId]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? [(int) $r['x'], (int) $r['y']] : null;
    }
}
