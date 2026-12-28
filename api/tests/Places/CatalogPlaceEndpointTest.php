<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Config;
use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use App\Places\Items;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/**
 * 取り込んで置く（区切り 12）。POST /places/{id}/items の本文の catalog_definition_id（汎用の定義か、ほかの人の公開中の定義）。
 * サーバは、先に自分の写しを決め（その定義を取り込み元とする、自分の、隠されていない定義のうち、いちばん古いもの。無ければ作る）、
 * 次に、写しの実物を作る。応答は definition_id のときと同じ {item, definition}（definition は写し）
 */
final class CatalogPlaceEndpointTest extends PlaceCase
{
    private const MESSAGE = '自分の定義を選んでください';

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

    /** 汎用の定義を DB に入れ、その種類の最初の id を返す */
    private function generic(string $kind): int
    {
        (new GenericCatalog($this->pdo, $this->definitionsRepo()))->sync();
        $st = $this->pdo->prepare('SELECT MIN(id) FROM definitions WHERE generic_key IS NOT NULL AND hidden_at IS NULL AND kind = ?');
        $st->execute([$kind]);
        $id = (int) $st->fetchColumn();
        $this->assertGreaterThan(0, $id);
        return $id;
    }

    /** b の、公開中の定義（ポート 2 個）の id */
    private function theirsPublished(array $over = []): int
    {
        $id = $this->create($this->b['cookies'], $over)['id'];
        $this->publishForTest($id);
        return $id;
    }

    /** @param array<string,mixed> $over @return array<string,mixed> 結線図に載せる本文 */
    private function body(int $placeId, int $catalogId, array $over = []): array
    {
        return array_replace(['diagram_id' => $this->wholeOf($placeId), 'catalog_definition_id' => $catalogId, 'name' => null, 'x' => 10, 'y' => 20], $over);
    }

    /** @param array<string,mixed> $over */
    private function placeFrom(int $placeId, int $catalogId, array $over = []): Response
    {
        return $this->call('POST', "/places/$placeId/items", $this->body($placeId, $catalogId, $over), $this->a['cookies']);
    }

    /** a の、その定義を取り込み元とする定義の id（小さい順） @return list<int> */
    private function copiesOf(int $sourceId): array
    {
        $st = $this->pdo->prepare('SELECT id FROM definitions WHERE owner_id = ? AND source_definition_id = ? ORDER BY id');
        $st->execute([$this->a['id'], $sourceId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
    }

    private function importCount(int $id): int
    {
        $st = $this->pdo->prepare('SELECT import_count FROM definitions WHERE id = ?');
        $st->execute([$id]);
        return (int) $st->fetchColumn();
    }

    /** a の定義の数 */
    private function definitionCountOfA(): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ?');
        $st->execute([$this->a['id']]);
        return (int) $st->fetchColumn();
    }

    public function testGenericMakesOneCopyAndReusesIt(): void
    {
        $place = $this->place($this->a['cookies']);
        $generic = $this->generic('adapter');
        $res = $this->placeFrom($place['id'], $generic);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copies = $this->copiesOf($generic);
        $this->assertCount(1, $copies);
        [$copy] = $copies;
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $this->assertSame($copy, $res->body['definition']['id']);
        $this->assertSame(['id', 'kind', 'maker', 'model', 'name', 'cable_length_cm', 'width_cm', 'depth_cm', 'height_cm', 'ports'], array_keys($res->body['definition']));
        $this->assertSame('adapter', $res->body['definition']['kind']);
        // 写しは、自分の、公開していない定義
        $row = $this->definitionsRepo()->find($copy);
        $this->assertNotNull($row);
        $this->assertSame([$this->a['id'], 'private', false], [$row['owner_id'], $row['publish_state'], $row['generic']]);
        // もう 1 度置くと、写しは増えず、実物が 2 個
        $res = $this->placeFrom($place['id'], $generic, ['x' => 300]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([$copy], $this->copiesOf($generic));
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $graph = $this->graph($this->a['cookies'], $place['id']);
        $this->assertSame([$copy, $copy], array_column($graph['items'], 'definition_id'));
        $this->assertSame([$copy], array_column($graph['definitions'], 'id'));
        $this->assertCount(2, $graph['diagram_items']);
    }

    public function testOthersPublishedDefinition(): void
    {
        $place = $this->place($this->a['cookies']);
        $theirs = $this->theirsPublished();
        $this->assertSame(0, $this->importCount($theirs));
        $res = $this->placeFrom($place['id'], $theirs);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        [$copy] = $this->copiesOf($theirs);
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $this->assertSame(['入力', '出力 1'], array_column($res->body['definition']['ports'], 'label'));
        $this->assertSame(1, $this->importCount($theirs));
        // 2 回目は写しを使う。取り込まれた回数は増えない
        $res = $this->placeFrom($place['id'], $theirs);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame([$copy], $this->copiesOf($theirs));
        $this->assertSame(1, $this->importCount($theirs));
        $this->assertSame(2, $this->rows('items'));
        // 元の定義には、実物ができない（b の定義の実物は 0）
        $this->assertSame(0, $this->definitionsRepo()->itemCount($theirs));
    }

    public function testUnavailableIsTheSame422(): void
    {
        $place = $this->place($this->a['cookies']);
        $ids = [];
        foreach (['private', 'pending', 'rejected', 'held'] as $state) {
            $id = $this->create($this->b['cookies'])['id'];
            $this->pdo->prepare('UPDATE definitions SET publish_state = ? WHERE id = ?')->execute([$state, $id]);
            $ids[$state] = $id;
        }
        $hidden = $this->theirsPublished();
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $hidden]);
        $ids['隠された'] = $hidden;
        $hiddenGeneric = $this->generic('adapter');
        $this->definitionsRepo()->setGenericHidden($hiddenGeneric, true);
        $ids['隠された汎用'] = $hiddenGeneric;
        $ids['無い'] = 999999;
        $ids['自分の定義'] = $this->create($this->a['cookies'])['id'];
        $mine = $this->create($this->a['cookies'])['id'];
        $this->publishForTest($mine);
        $ids['自分の公開中の定義'] = $mine;
        $before = $this->definitionCountOfA();
        $room = $this->room($this->a['cookies'], $place['id']);
        foreach ($ids as $label => $id) {
            $res = $this->placeFrom($place['id'], $id);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['definition_id' => self::MESSAGE], $res->body['error']['fields'], $label);
            // 配置図からも同じ
            $res = $this->call('POST', "/places/{$place['id']}/items", [
                'catalog_definition_id' => $id, 'placement' => ['room_id' => $room['id'], 'x_cm' => 10, 'y_cm' => 10, 'rotation' => 0, 'height_cm' => null],
            ], $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['definition_id' => self::MESSAGE], $res->body['error']['fields'], $label);
        }
        $this->assertSame($before, $this->definitionCountOfA());
        $this->assertSame(0, $this->rows('items'));
        foreach ($ids as $id) {
            $this->assertSame(0, $this->importCount($id));
        }
    }

    public function testBadShapesAre422(): void
    {
        $place = $this->place($this->a['cookies']);
        foreach (['1', 0, -1, null, 1.0, [1]] as $raw) {
            $res = $this->placeFrom($place['id'], 1, ['catalog_definition_id' => $raw]);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertSame(['definition_id' => self::MESSAGE], $res->body['error']['fields']);
        }
        $this->assertSame(0, $this->rows('items'));
    }

    public function testExistingCopyIsUsedAfterTheOwnerWithdraws(): void
    {
        $place = $this->place($this->a['cookies']);
        $theirs = $this->theirsPublished();
        $first = $this->placeFrom($place['id'], $theirs);
        $this->assertSame(201, $first->status);
        $copy = $first->body['item']['definition_id'];
        // 持ち主が公開をやめた。写しを使って置ける（元の状態は見ない）
        $this->pdo->prepare("UPDATE definitions SET publish_state = 'private' WHERE id = ?")->execute([$theirs]);
        $res = $this->placeFrom($place['id'], $theirs);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $this->assertSame([$copy], $this->copiesOf($theirs));
        // 元が隠されても同じ
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $theirs]);
        $res = $this->placeFrom($place['id'], $theirs);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($copy, $res->body['item']['definition_id']);
        // 取り込みの API（POST /definitions/{id}/copy）で作った写しも、同じに使う
        $other = $this->theirsPublished(['name' => '別の物']);
        $imported = $this->call('POST', "/definitions/$other/copy", null, $this->a['cookies']);
        $this->assertSame(201, $imported->status, json_encode($imported->body, JSON_UNESCAPED_UNICODE) ?: '');
        $res = $this->placeFrom($place['id'], $other);
        $this->assertSame($imported->body['definition']['id'], $res->body['item']['definition_id']);
    }

    public function testEditedCopyIsUsed(): void
    {
        $place = $this->place($this->a['cookies']);
        $generic = $this->generic('adapter');
        $copy = $this->placeFrom($place['id'], $generic)->body['item']['definition_id'];
        $row = $this->definitionsRepo()->find($copy);
        $this->assertNotNull($row);
        $put = $this->call('PUT', "/definitions/$copy", [
            'version' => $row['version'], 'kind' => 'adapter', 'maker' => '', 'model' => '', 'name' => '直した変換',
            'purchase_url' => null, 'manual_url' => null, 'memo' => '', 'width_cm' => null, 'depth_cm' => null, 'height_cm' => null, 'cable_length_cm' => null,
            'ports' => array_map(static fn (array $p): array => ['port_key' => $p['port_key'], 'label' => $p['label'], 'shape' => $p['shape'], 'gender' => $p['gender'], 'standard' => $p['standard'], 'direction' => $p['direction']], $row['ports']),
        ], $this->a['cookies']);
        $this->assertSame(200, $put->status, json_encode($put->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(2, $this->definitionsRepo()->find($copy)['version'] ?? null);
        $res = $this->placeFrom($place['id'], $generic);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($copy, $res->body['item']['definition_id']);
        $this->assertSame('直した変換', $res->body['definition']['name']);
        $this->assertSame([$copy], $this->copiesOf($generic));
    }

    public function testBothOrNeither(): void
    {
        $place = $this->place($this->a['cookies']);
        $mine = $this->create($this->a['cookies'])['id'];
        $generic = $this->generic('adapter');
        $res = $this->placeFrom($place['id'], $generic, ['definition_id' => $mine]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['definition_id' => self::MESSAGE], $res->body['error']['fields']);
        $body = $this->body($place['id'], $generic);
        unset($body['catalog_definition_id']);
        $res = $this->call('POST', "/places/{$place['id']}/items", $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['definition_id' => self::MESSAGE], $res->body['error']['fields']);
        $this->assertSame([], $this->copiesOf($generic));
        $this->assertSame(0, $this->rows('items'));
    }

    public function testOtherErrorsMakeNoCopy(): void
    {
        // 本文のほかの誤り（位置、知らない項目）は、写しを作る前に断る
        $place = $this->place($this->a['cookies']);
        $generic = $this->generic('adapter');
        $res = $this->placeFrom($place['id'], $generic, ['x' => 1.5, 'note' => '']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['x' => '位置は -100000 から 100000 の整数で送ってください', 'body' => '知らない項目があります'], $res->body['error']['fields']);
        $this->assertSame([], $this->copiesOf($generic));
    }

    public function testCableLengthOnCatalogCable(): void
    {
        // 汎用のケーブルは、結線図に、長さつきで置ける
        $place = $this->place($this->a['cookies']);
        $cable = $this->generic('cable');
        $res = $this->placeFrom($place['id'], $cable, ['cable_length_cm' => 150]);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(150, (int) $res->body['item']['cable_length_cm']);
        $res = $this->placeFrom($place['id'], $cable, ['cable_length_cm' => 10000]);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['cable_length_cm' => '0.1 から 9999.9 の間で入れてください'], $res->body['error']['fields']);
    }

    public function testItemLimitKeepsTheCopy(): void
    {
        $place = $this->place($this->a['cookies']);
        $mine = $this->create($this->a['cookies'])['id'];
        $st = $this->pdo->prepare('INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, ?)');
        for ($i = 0; $i < Items::MAX_PER_PLACE; $i++) {
            $st->execute([$place['id'], $mine, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $generic = $this->generic('adapter');
        $res = $this->placeFrom($place['id'], $generic);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('1 つの場所に置ける実物は 300 個までです', $res->body['error']['message']);
        $this->assertCount(1, $this->copiesOf($generic));
        $this->assertSame(Items::MAX_PER_PLACE, $this->rows('items'));
    }

    public function testDefinitionLimit(): void
    {
        $place = $this->place($this->a['cookies']);
        $generic = $this->generic('adapter');
        $already = $this->theirsPublished();
        $this->assertSame(201, $this->placeFrom($place['id'], $already)->status);
        for ($i = $this->definitionCountOfA(); $i < Definitions::MAX_PER_OWNER; $i++) {
            $this->insertDefinition($this->a['id']);
        }
        // 写しを作るときは、実物の上限（TOO_MANY）と見分けられるコード。文は、定義の登録と同じ
        $res = $this->placeFrom($place['id'], $generic);
        $this->assertError($res, 409, 'DEFINITIONS_FULL');
        $this->assertSame('定義は 500 個までです', $res->body['error']['message']);
        $this->assertSame([], $this->copiesOf($generic));
        // すでに写しがあれば、上限でも置ける
        $res = $this->placeFrom($place['id'], $already);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(2, $this->rows('items'));
    }

    public function testPlacedInRoom(): void
    {
        $place = $this->place($this->a['cookies']);
        $room = $this->room($this->a['cookies'], $place['id']);
        $theirs = $this->theirsPublished();
        $body = ['catalog_definition_id' => $theirs, 'name' => '机のハブ', 'placement' => ['room_id' => $room['id'], 'x_cm' => 120, 'y_cm' => 80, 'rotation' => 90, 'height_cm' => null]];
        $res = $this->call('POST', "/places/{$place['id']}/items", $body, $this->a['cookies']);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        [$copy] = $this->copiesOf($theirs);
        $this->assertSame([$copy, $room['id'], 120], [$res->body['item']['definition_id'], $res->body['item']['room_id'], $res->body['item']['plan_x_cm']]);
        $this->assertSame($copy, $res->body['definition']['id']);
        $this->assertSame([], $this->graph($this->a['cookies'], $place['id'])['diagram_items']);
        // もう 1 度置いても、写しは 1 つ
        $res = $this->call('POST', "/places/{$place['id']}/items", $body, $this->a['cookies']);
        $this->assertSame(201, $res->status);
        $this->assertSame([$copy], $this->copiesOf($theirs));
        // ケーブルの定義は、部屋に置けない（いまと同じ誤り）。写しも作らない
        $cable = $this->generic('cable');
        $res = $this->call('POST', "/places/{$place['id']}/items", ['catalog_definition_id' => $cable] + $body, $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame(['definition_id' => 'ケーブルは、部屋には置けません'], $res->body['error']['fields']);
        $this->assertSame([], $this->copiesOf($cable));
    }

    public function testConcurrentRequestsMakeOneCopy(): void
    {
        // 2 つの接続で、同じ人が同じ定義を同時に置く。1 つ目の要求が、写しを探して見つからなかった後、
        // 写しのトランザクションを始める直前に、2 つ目の要求（別の接続）が、写しを作って実物を置き終える
        $place = $this->place($this->a['cookies']);
        $generic = $this->generic('adapter');
        $recording = RecordingPdo::open();
        $raced = false;
        $recording->beforeBegin = function () use ($recording, $place, $generic, &$raced): void {
            // 写しのトランザクションの直前（持ち主の読み → 写しを探す読み → BEGIN）だけ
            $sqls = $recording->sqls;
            $n = count($sqls);
            if ($raced || $n < 2 || !str_contains($sqls[$n - 1], 'source_definition_id = ?') || !str_contains($sqls[$n - 2], 'SELECT owner_id FROM definitions')) {
                return;
            }
            $raced = true;
            $res = $this->placeFrom($place['id'], $generic);
            $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        };
        $res = $this->handleWith($recording, 'POST', "/places/{$place['id']}/items", $this->body($place['id'], $generic));
        $this->assertTrue($raced);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $copies = $this->copiesOf($generic);
        $this->assertCount(1, $copies);
        $this->assertSame($copies[0], $res->body['item']['definition_id']);
        $this->assertSame(2, $this->rows('items'));
        $this->assertSame(1, $this->importCount($generic));
    }

    public function testLockOrder(): void
    {
        // 写しのトランザクション（利用者の行 → 元の定義）を終えてから、場所のトランザクション（最初の文が場所の行）に入る。
        // 場所の行を押さえたまま、利用者の行をロックしない
        $place = $this->place($this->a['cookies']);
        $theirs = $this->theirsPublished();
        $recording = RecordingPdo::open();
        $res = $this->handleWith($recording, 'POST', "/places/{$place['id']}/items", $this->body($place['id'], $theirs));
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');

        $sqls = $recording->sqls;
        $log = implode("\n", $sqls);
        $copyBegin = null;
        foreach (array_keys($sqls, 'BEGIN', true) as $i) {
            if (preg_match('/FROM users WHERE id = \? FOR UPDATE/', $sqls[$i + 1] ?? '') === 1) {
                $copyBegin = $i;
                break;
            }
        }
        $this->assertNotNull($copyBegin, $log);
        $placeBegin = null;
        foreach (array_keys($sqls, 'BEGIN', true) as $i) {
            if ($i > $copyBegin && preg_match('/FROM places p WHERE p\.id = \? AND p\.owner_id = \? FOR UPDATE/', $sqls[$i + 1] ?? '') === 1) {
                $placeBegin = $i;
                break;
            }
        }
        $this->assertNotNull($placeBegin, $log);
        $copy = array_slice($sqls, $copyBegin + 1, $placeBegin - $copyBegin - 1);
        $this->assertNotSame([], preg_grep('/FROM definitions WHERE id = \? FOR UPDATE/', $copy), $log);
        $this->assertSame([], preg_grep('/places/', $copy), $log);
        $inPlace = array_slice($sqls, $placeBegin + 1);
        $this->assertSame([], preg_grep('/users[^;]*FOR (UPDATE|SHARE)/s', $inPlace), $log);
        $this->assertFalse($recording->inTransaction());
    }

    /** @param array<string,mixed> $body */
    private function handleWith(\PDO $pdo, string $method, string $path, array $body): Response
    {
        $dir = PrivateDir::create();
        $kernel = new Kernel(
            new Config(TestDb::values()),
            fn (): \PDO => $pdo,
            $dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $this->clock->closure(),
        );
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        try {
            return $kernel->handle(new Request($method, $path, [], $headers, json_encode($body, JSON_THROW_ON_ERROR), $this->a['cookies']));
        } finally {
            PrivateDir::remove($dir);
        }
    }
}
