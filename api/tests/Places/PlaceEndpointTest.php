<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\LastPlace;
use App\Places\Places;

final class PlaceEndpointTest extends PlaceCase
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

    /** @return list<array<string,mixed>> */
    private function list(array $cookies): array
    {
        $res = $this->call('GET', '/places', null, $cookies);
        $this->assertSame(200, $res->status);
        return $res->body['places'];
    }

    public function testCreateAppearsInList(): void
    {
        // ログインのときに、それぞれ「自宅」が 1 つできている
        $home = $this->list($this->a['cookies']);
        $this->assertSame([['id' => $this->firstPlaceOf($this->a['id']), 'name' => '自宅', 'item_count' => 0, 'updated_at' => '2026-01-01T00:00:00Z', 'share_token' => null]], $home);
        $theirs = $this->list($this->b['cookies']);
        $this->clock->advance(3661);
        $res = $this->call('POST', '/places', ['name' => ' 実家 '], $this->a['cookies']);
        $this->assertSame(201, $res->status);
        $place = $res->body['place'];
        $this->assertIsInt($place['id']);
        $this->assertSame(['id' => $place['id'], 'name' => '実家', 'item_count' => 0, 'updated_at' => '2026-01-01T01:01:01Z', 'share_token' => null], $place);
        $this->assertSame([...$home, $place], $this->list($this->a['cookies']));
        // ほかの人の一覧は変わらない
        $this->assertSame($theirs, $this->list($this->b['cookies']));
        $st = $this->pdo->prepare('SELECT owner_id, created_at FROM places WHERE id = ?');
        $st->execute([$place['id']]);
        $row = $st->fetch(\PDO::FETCH_ASSOC);
        $this->assertSame([(string) $this->a['id'], '2026-01-01 01:01:01'], [(string) $row['owner_id'], $row['created_at']]);
    }

    public function testListIsInCreatedOrder(): void
    {
        $first = $this->place($this->a['cookies'], '別荘');
        $second = $this->place($this->a['cookies'], 'あ事務所');
        // 後から名前を変えても、並びは作った順のまま
        $this->clock->advance(60);
        $this->call('PUT', '/places/' . $first['id'], ['name' => 'ん別荘'], $this->a['cookies']);
        $this->assertSame([$this->firstPlaceOf($this->a['id']), $first['id'], $second['id']], array_column($this->list($this->a['cookies']), 'id'));
    }

    public function testItemCount(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $def = $this->insertDefinition($this->a['id']);
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)'
        );
        foreach ([$place['id'], $place['id'], $other['id']] as $p) {
            $st->execute([$p, $def, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $counts = array_column($this->list($this->a['cookies']), 'item_count', 'id');
        $this->assertSame([$this->firstPlaceOf($this->a['id']) => 0, $place['id'] => 2, $other['id'] => 1], $counts);
    }

    public function testRename(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->clock->advance(86400 + 7);
        $res = $this->call('PUT', '/places/' . $place['id'], ['name' => '実家'], $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['id' => $place['id'], 'name' => '実家', 'item_count' => 0, 'updated_at' => '2026-01-02T00:00:07Z', 'share_token' => null], $res->body['place']);
        $this->assertSame(['自宅', '実家'], array_column($this->list($this->a['cookies']), 'name'));
    }

    public function testRenameValidates(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('PUT', '/places/' . $place['id'], ['name' => str_repeat('あ', 61)], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame('名前は 60 文字以内で入れてください', $res->body['error']['fields']['name']);
        $st = $this->pdo->prepare('SELECT name FROM places WHERE id = ?');
        $st->execute([$place['id']]);
        $this->assertSame('自宅', $st->fetchColumn());
    }

    public function testDelete(): void
    {
        $place = $this->place($this->a['cookies']);
        $home = $this->list($this->a['cookies'])[0];
        $res = $this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([$home], $this->list($this->a['cookies']));
        // 残るのは、2 人の「自宅」だけ
        $this->assertSame(2, $this->rows('places'));
        // もう無いので 404
        $this->assertError($this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testDeleteRemovesItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->insertDefinition($this->a['id']);
        $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)'
        )->execute([$place['id'], $def, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        $this->assertSame(200, $this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies'])->status);
        $this->assertSame(0, $this->rows('items'));
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ?');
        $st->execute([$this->a['id']]);
        $this->assertSame(1, (int) $st->fetchColumn());
    }

    public function testRequiresLogin(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->assertError($this->call('GET', '/places'), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('POST', '/places', ['name' => '自宅']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', '/places/' . $place['id'], ['name' => 'x']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', '/places/' . $place['id']), 401, 'UNAUTHENTICATED');
        // 作った 1 つと、2 人の「自宅」
        $this->assertSame(3, $this->rows('places'));
    }

    public function testOthersPlaceIsNotFound(): void
    {
        $place = $this->place($this->a['cookies']);
        $before = $this->pdo->query('SELECT * FROM places')->fetchAll(\PDO::FETCH_ASSOC);
        $this->assertError($this->call('PUT', '/places/' . $place['id'], ['name' => '乗っ取り'], $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', '/places/' . $place['id'], null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->pdo->query('SELECT * FROM places')->fetchAll(\PDO::FETCH_ASSOC));
    }

    public function testOthersPlaceNameIsCheckedAfterOwnership(): void
    {
        // ほかの人の場所に、誤った名前を送っても 422 ではなく 404（あることを教えない）
        $place = $this->place($this->a['cookies']);
        $this->assertError($this->call('PUT', '/places/' . $place['id'], ['name' => ''], $this->b['cookies']), 404, 'NOT_FOUND');
    }

    public function testBadIdsAreNotFound(): void
    {
        foreach (['abc', '0', '01', '999999', '99999999999999999999'] as $id) {
            $this->assertError($this->call('PUT', '/places/' . $id, ['name' => 'x'], $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', '/places/' . $id, null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
    }

    public function testLimit(): void
    {
        $this->assertSame(20, Places::MAX_PER_OWNER);
        // ログインのときにできた「自宅」も、数に入る（あと 19 個作れる）
        for ($i = 2; $i <= Places::MAX_PER_OWNER; $i++) {
            $this->place($this->a['cookies'], "場所 $i");
        }
        $this->assertCount(20, $this->list($this->a['cookies']));
        $res = $this->call('POST', '/places', ['name' => '21 個目'], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('場所は 20 個までです', $res->body['error']['message']);
        $this->assertCount(20, $this->list($this->a['cookies']));
        // 上限は人ごと
        $this->place($this->b['cookies']);
    }

    public function testEmptyNameIs422(): void
    {
        foreach ([['name' => ''], ['name' => '   '], [], ['name' => ['自宅']], ['name' => "自宅\n"]] as $body) {
            $res = $this->call('POST', '/places', $body, $this->a['cookies']);
            $this->assertError($res, 422, 'VALIDATION');
            $this->assertArrayHasKey('name', $res->body['error']['fields']);
        }
        $this->assertSame('名前を入れてください', $this->call('POST', '/places', ['name' => ''], $this->a['cookies'])->body['error']['fields']['name']);
        // 2 人の「自宅」のほかは、できていない
        $this->assertSame(2, $this->rows('places'));
    }

    public function testOwnedBy(): void
    {
        $place = $this->place($this->a['cookies']);
        $places = new Places($this->pdo, $this->clock->closure());
        $row = $places->ownedBy($place['id'], $this->a['id']);
        $this->assertSame($place['id'], $row['id'] ?? null);
        $this->assertSame('自宅', $row['name'] ?? null);
        $this->assertNull($places->ownedBy($place['id'], $this->b['id']));
        $this->assertNull($places->ownedBy($place['id'] + 1000, $this->a['id']));
        $this->pdo->beginTransaction();
        $this->assertSame($place['id'], $places->ownedBy($place['id'], $this->a['id'], true)['id'] ?? null);
        $this->pdo->rollBack();
    }

    public function testRenameAndDeleteCheckOwner(): void
    {
        // 呼ぶ側が持ち主の確かめを忘れても、ほかの人の行には届かない
        $place = $this->place($this->a['cookies'], '別荘');
        $places = new Places($this->pdo, $this->clock->closure());
        $nameOf = function () use ($place): string|false {
            $st = $this->pdo->prepare('SELECT name FROM places WHERE id = ?');
            $st->execute([$place['id']]);
            return $st->fetchColumn();
        };
        $this->assertFalse($places->rename($place['id'], $this->b['id'], '乗っ取り'));
        $this->assertFalse($places->delete($place['id'], $this->b['id']));
        $this->assertSame('別荘', $nameOf());
        $this->assertTrue($places->rename($place['id'], $this->a['id'], '実家'));
        $this->assertSame('実家', $nameOf());
        $this->assertTrue($places->delete($place['id'], $this->a['id']));
        $this->assertFalse($nameOf());
        $this->assertSame(2, $this->rows('places'));
    }

    public function testLastPlaceCannotBeDeleted(): void
    {
        // 場所が 2 つ → 1 つ目は消せる。残りの 1 つ → 409 LAST_PLACE で、場所も中身も残る
        $home = $this->firstPlaceOf($this->a['id']);
        $other = $this->place($this->a['cookies'], '実家');
        $res = $this->call('DELETE', '/places/' . $home, null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $def = $this->create($this->a['cookies']);
        $item = $this->item($this->a['cookies'], $other['id'], $def['id']);
        $room = $this->room($this->a['cookies'], $other['id']);
        $before = [
            $this->pdo->query('SELECT * FROM places ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM diagrams ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM rooms ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ];
        $res = $this->call('DELETE', '/places/' . $other['id'], null, $this->a['cookies']);
        $this->assertSame(409, $res->status);
        $this->assertSame(['error' => ['code' => 'LAST_PLACE', 'message' => '場所は、1 つ以上が要ります。最後の場所は消せません']], $res->body);
        $this->assertSame($before, [
            $this->pdo->query('SELECT * FROM places ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM items ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM diagrams ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM diagram_items ORDER BY diagram_id, item_id')->fetchAll(\PDO::FETCH_ASSOC),
            $this->pdo->query('SELECT * FROM rooms ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC),
        ]);
        $this->assertSame([$other['id']], array_column($this->list($this->a['cookies']), 'id'));
        $this->assertSame([$item['id']], array_column($this->graph($this->a['cookies'], $other['id'])['items'], 'id'));
        $this->assertSame([$room['id']], array_column($this->graph($this->a['cookies'], $other['id'])['rooms'], 'id'));
    }

    public function testOthersLastPlaceIsNotFound(): void
    {
        // ほかの人の最後の場所 → 404（LAST_PLACE を出さない。あることを教えない）
        $theirs = $this->firstPlaceOf($this->b['id']);
        $res = $this->call('DELETE', '/places/' . $theirs, null, $this->a['cookies']);
        $this->assertSame(['error' => ['code' => 'NOT_FOUND', 'message' => '見つかりません']], $res->body);
        $this->assertSame(404, $res->status);
        // 自分が 1 つしか持っていなくても、ほかの人の場所は 404
        $this->assertCount(1, $this->list($this->a['cookies']));
        $this->assertSame([$theirs], array_column($this->list($this->b['cookies']), 'id'));
    }

    public function testRepoDeleteRefusesLastPlace(): void
    {
        $places = new Places($this->pdo, $this->clock->closure());
        $home = $this->firstPlaceOf($this->a['id']);
        try {
            $places->delete($home, $this->a['id']);
            $this->fail('断られない');
        } catch (LastPlace) {
        }
        $this->assertFalse($this->pdo->inTransaction());
        $this->assertSame([$home], array_column($this->list($this->a['cookies']), 'id'));
        // ほかの人の場所は、最後の 1 つでも、ただ false（消さない）
        $this->assertFalse($places->delete($this->firstPlaceOf($this->b['id']), $this->a['id']));
    }

    public function testEnsureFirst(): void
    {
        $places = new Places($this->pdo, $this->clock->closure());
        $home = $this->firstPlaceOf($this->a['id']);
        // 場所があれば、何もしない
        $places->ensureFirst($this->a['id']);
        $this->assertSame([$home], array_column($this->list($this->a['cookies']), 'id'));
        // 0 個なら、「自宅」と結線図「全体」を作る
        $this->pdo->prepare('DELETE FROM places WHERE owner_id = ?')->execute([$this->a['id']]);
        $this->clock->advance(60);
        $places->ensureFirst($this->a['id']);
        $list = $this->list($this->a['cookies']);
        $this->assertSame([['name' => '自宅', 'item_count' => 0, 'updated_at' => '2026-01-01T00:01:00Z', 'share_token' => null]], array_map(static fn (array $p): array => array_diff_key($p, ['id' => 1]), $list));
        $st = $this->pdo->prepare('SELECT name FROM diagrams WHERE place_id = ?');
        $st->execute([$list[0]['id']]);
        $this->assertSame(['全体'], $st->fetchAll(\PDO::FETCH_COLUMN));
        $this->assertFalse($this->pdo->inTransaction());
    }
}
