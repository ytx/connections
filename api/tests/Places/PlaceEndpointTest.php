<?php
declare(strict_types=1);

namespace Tests\Places;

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
        $this->a = $this->login('a@example.com');
        $this->b = $this->login('b@example.com');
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
        $this->clock->advance(3661);
        $res = $this->call('POST', '/places', ['name' => ' 自宅 '], $this->a['cookies']);
        $this->assertSame(201, $res->status);
        $place = $res->body['place'];
        $this->assertIsInt($place['id']);
        $this->assertSame(['id' => $place['id'], 'name' => '自宅', 'item_count' => 0, 'updated_at' => '2026-01-01T01:01:01Z'], $place);
        $this->assertSame([$place], $this->list($this->a['cookies']));
        $this->assertSame([], $this->list($this->b['cookies']));
        $row = $this->pdo->query('SELECT owner_id, created_at FROM places')->fetch(\PDO::FETCH_ASSOC);
        $this->assertSame([(string) $this->a['id'], '2026-01-01 01:01:01'], [(string) $row['owner_id'], $row['created_at']]);
    }

    public function testListIsInCreatedOrder(): void
    {
        $first = $this->place($this->a['cookies'], '別荘');
        $second = $this->place($this->a['cookies'], 'あ事務所');
        // 後から名前を変えても、並びは作った順のまま
        $this->clock->advance(60);
        $this->call('PUT', '/places/' . $first['id'], ['name' => 'ん別荘'], $this->a['cookies']);
        $this->assertSame([$first['id'], $second['id']], array_column($this->list($this->a['cookies']), 'id'));
    }

    public function testItemCount(): void
    {
        $place = $this->place($this->a['cookies']);
        $other = $this->place($this->a['cookies'], '実家');
        $def = $this->insertDefinition($this->a['id']);
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, diagram_x, diagram_y, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, 0, 0, NULL, ?, ?)'
        );
        foreach ([$place['id'], $place['id'], $other['id']] as $p) {
            $st->execute([$p, $def, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $counts = array_column($this->list($this->a['cookies']), 'item_count', 'id');
        $this->assertSame([$place['id'] => 2, $other['id'] => 1], $counts);
    }

    public function testRename(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->clock->advance(86400 + 7);
        $res = $this->call('PUT', '/places/' . $place['id'], ['name' => '実家'], $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['id' => $place['id'], 'name' => '実家', 'item_count' => 0, 'updated_at' => '2026-01-02T00:00:07Z'], $res->body['place']);
        $this->assertSame('実家', $this->list($this->a['cookies'])[0]['name']);
    }

    public function testRenameValidates(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('PUT', '/places/' . $place['id'], ['name' => str_repeat('あ', 61)], $this->a['cookies']);
        $this->assertError($res, 422, 'VALIDATION');
        $this->assertSame('名前は 60 文字以内で入れてください', $res->body['error']['fields']['name']);
        $this->assertSame('自宅', $this->pdo->query('SELECT name FROM places')->fetchColumn());
    }

    public function testDelete(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertSame([], $this->list($this->a['cookies']));
        $this->assertSame(0, $this->rows('places'));
        // もう無いので 404
        $this->assertError($this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies']), 404, 'NOT_FOUND');
    }

    public function testDeleteRemovesItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $def = $this->insertDefinition($this->a['id']);
        $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, diagram_x, diagram_y, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, 0, 0, NULL, ?, ?)'
        )->execute([$place['id'], $def, '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        $this->assertSame(200, $this->call('DELETE', '/places/' . $place['id'], null, $this->a['cookies'])->status);
        $this->assertSame(0, $this->rows('items'));
        $this->assertSame(1, $this->rows('definitions'));
    }

    public function testRequiresLogin(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->assertError($this->call('GET', '/places'), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('POST', '/places', ['name' => '自宅']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('PUT', '/places/' . $place['id'], ['name' => 'x']), 401, 'UNAUTHENTICATED');
        $this->assertError($this->call('DELETE', '/places/' . $place['id']), 401, 'UNAUTHENTICATED');
        $this->assertSame(1, $this->rows('places'));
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
        for ($i = 1; $i <= Places::MAX_PER_OWNER; $i++) {
            $this->place($this->a['cookies'], "場所 $i");
        }
        $res = $this->call('POST', '/places', ['name' => '21 個目'], $this->a['cookies']);
        $this->assertError($res, 409, 'TOO_MANY');
        $this->assertSame('場所は 20 個までです', $res->body['error']['message']);
        $this->assertSame(20, $this->rows('places'));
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
        $this->assertSame(0, $this->rows('places'));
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
        $place = $this->place($this->a['cookies']);
        $places = new Places($this->pdo, $this->clock->closure());
        $this->assertFalse($places->rename($place['id'], $this->b['id'], '乗っ取り'));
        $this->assertFalse($places->delete($place['id'], $this->b['id']));
        $this->assertSame('自宅', $this->pdo->query('SELECT name FROM places')->fetchColumn());
        $this->assertTrue($places->rename($place['id'], $this->a['id'], '実家'));
        $this->assertSame('実家', $this->pdo->query('SELECT name FROM places')->fetchColumn());
        $this->assertTrue($places->delete($place['id'], $this->a['id']));
        $this->assertSame(0, $this->rows('places'));
    }
}
