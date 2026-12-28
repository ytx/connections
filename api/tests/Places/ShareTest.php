<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\Request;
use App\Http\Response;
use App\Places\Connections;
use App\Places\DiagramLines;
use App\Places\Diagrams;
use App\Places\Furniture;
use App\Places\Graph;
use App\Places\Items;
use App\Places\Places;
use App\Places\Rooms;

/**
 * 場所の公開リンク（区切り 13）。作る・作り直す（PUT /places/{id}/share）、無効にする（DELETE）、鍵なしで読む（GET /shared/{token}）
 */
final class ShareTest extends PlaceCase
{
    /** @var array{id:int, public_id:string, cookies:array<string,string>} */
    private array $a;
    /** @var array{id:int, public_id:string, cookies:array<string,string>} */
    private array $b;

    protected function setUp(): void
    {
        parent::setUp();
        $this->a = $this->loginAs('a');
        $this->b = $this->loginAs('b');
    }

    public function testShareReturnsTokenOf32UrlSafeChars(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('PUT', "/places/{$place['id']}/share", null, $this->a['cookies']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['token'], array_keys($res->body));
        $this->assertMatchesRegularExpression('/\A[A-Za-z0-9_-]{32}\z/', $res->body['token']);
        $this->assertSame($res->body['token'], $this->tokenInDb($place['id']));
        $this->assertSame(200, $this->shared($res->body['token'])->status);
    }

    public function testShareAgainChangesTokenAndOldOneIs404(): void
    {
        $place = $this->place($this->a['cookies']);
        $first = $this->share($this->a['cookies'], $place['id']);
        $second = $this->share($this->a['cookies'], $place['id']);
        $this->assertNotSame($first, $second);
        $this->assertNotFound($this->shared($first));
        $this->assertSame(200, $this->shared($second)->status);
    }

    public function testUnshareMakesIt404(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $res = $this->call('DELETE', "/places/{$place['id']}/share", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertNull($this->tokenInDb($place['id']));
        $this->assertNotFound($this->shared($token));
    }

    public function testUnshareWithoutLinkIs200(): void
    {
        $place = $this->place($this->a['cookies']);
        $res = $this->call('DELETE', "/places/{$place['id']}/share", null, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['ok' => true], $res->body);
        $this->assertNull($this->tokenInDb($place['id']));
    }

    public function testOthersPlaceIs404ForShareAndUnshare(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $this->assertError($this->call('PUT', "/places/{$place['id']}/share", null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertError($this->call('DELETE', "/places/{$place['id']}/share", null, $this->b['cookies']), 404, 'NOT_FOUND');
        // 合言葉は変わらず、まだ開ける
        $this->assertSame($token, $this->tokenInDb($place['id']));
        $this->assertSame(200, $this->shared($token)->status);
        foreach (['abc', '0', '999999'] as $id) {
            $this->assertError($this->call('PUT', "/places/$id/share", null, $this->a['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', "/places/$id/share", null, $this->a['cookies']), 404, 'NOT_FOUND');
        }
    }

    public function testShareNeedsKey(): void
    {
        $place = $this->place($this->a['cookies']);
        $this->assertSame(401, $this->call('PUT', "/places/{$place['id']}/share")->status);
        $this->assertSame(401, $this->call('DELETE', "/places/{$place['id']}/share")->status);
        $this->assertNull($this->tokenInDb($place['id']));
    }

    public function testShareAndUnshareWithoutCsrfHeaderAreRejected(): void
    {
        $place = $this->place($this->a['cookies']);
        // 合言葉が無いときに、作れない
        $this->assertError($this->callWithoutCsrf('PUT', "/places/{$place['id']}/share", $this->a['cookies']), 403, 'CSRF');
        $this->assertNull($this->tokenInDb($place['id']));
        // 合言葉があるときに、作り直せない・消せない
        $token = $this->share($this->a['cookies'], $place['id']);
        $this->assertError($this->callWithoutCsrf('PUT', "/places/{$place['id']}/share", $this->a['cookies']), 403, 'CSRF');
        $this->assertError($this->callWithoutCsrf('DELETE', "/places/{$place['id']}/share", $this->a['cookies']), 403, 'CSRF');
        $this->assertSame($token, $this->tokenInDb($place['id']));
        $this->assertSame(200, $this->shared($token)->status);
    }

    public function testSharedNeverRenewsTheKeyCookie(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        // 鍵を出し直す時期（残り 370 日を切る）まで進める
        $this->clock->advance(31 * 86400);
        $expires = $this->sessionExpiresOf('a');
        $res = $this->shared($token, $this->a['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame([], $res->cookies);
        $this->assertSame($expires, $this->sessionExpiresOf('a'));
        // 鍵を使う道なら、この時期には出し直す（上の確かめが、意味のある状態で行われたことの確かめ）
        $this->assertCount(1, $this->call('GET', '/places', null, $this->a['cookies'])->cookies);
        $this->assertNotSame($expires, $this->sessionExpiresOf('a'));
    }

    public function testSharedBodyHasSameKeysAsGraph(): void
    {
        $c = $this->a['cookies'];
        $place = $this->place($c, '書斎');
        $hub = $this->create($c);
        $i1 = $this->item($c, $place['id'], $hub['id'], ['name' => 'ハブ 1']);
        $i2 = $this->item($c, $place['id'], $hub['id'], ['name' => 'ハブ 2']);
        $ports = $this->portRowIds($hub['id']);
        $this->assertSame(201, $this->connect($c, $place['id'], [$i1['id'], $ports[1]], [$i2['id'], $ports[0]])->status);
        $room = $this->room($c, $place['id']);
        $this->furniture($c, $room['id']);
        $this->placeItem($c, $i1['id'], $room['id']);
        $this->diagram($place['id'], 'もう 1 枚');
        $token = $this->share($c, $place['id']);

        $graph = $this->graph($c, $place['id']);
        $res = $this->shared($token);
        $this->assertSame(200, $res->status);
        $this->assertSame(array_keys($graph), array_keys($res->body));
        $this->assertSame($graph, $res->body);
        $this->assertCount(2, $res->body['items']);
        $this->assertCount(1, $res->body['connections']);
        $this->assertCount(2, $res->body['diagrams']);
    }

    public function testSharedWorksWithoutCookieAndWithSomeoneElsesCookie(): void
    {
        $place = $this->place($this->a['cookies'], '実家');
        $token = $this->share($this->a['cookies'], $place['id']);
        $none = $this->shared($token);
        $this->assertSame(200, $none->status);
        $this->assertSame('実家', $none->body['place']['name']);
        $other = $this->shared($token, $this->b['cookies']);
        $this->assertSame(200, $other->status);
        $this->assertSame($none->body, $other->body);
        $own = $this->shared($token, $this->a['cookies']);
        $this->assertSame($none->body, $own->body);
    }

    public function testSharedNeverContainsOwnerOrMemoOrLinks(): void
    {
        $c = $this->a['cookies'];
        $place = $this->place($c);
        $memo = 'メモの目印-' . bin2hex(random_bytes(4));
        $buy = 'https://example.com/buy-' . bin2hex(random_bytes(4));
        $manual = 'https://example.com/manual-' . bin2hex(random_bytes(4));
        $def = $this->create($c, ['memo' => $memo, 'purchase_url' => $buy, 'manual_url' => $manual]);
        $this->item($c, $place['id'], $def['id']);
        // ほかの場所の名前も出ない
        $this->place($c, 'ほかの場所の目印');
        $token = $this->share($c, $place['id']);

        $res = $this->shared($token);
        $this->assertSame(200, $res->status);
        $json = $res->encode()[1];
        foreach ([$this->a['public_id'], $memo, $buy, $manual, 'ほかの場所の目印', 'owner', 'publish', 'memo', 'purchase_url', 'manual_url'] as $secret) {
            $this->assertStringNotContainsString($secret, $json);
        }
        $this->assertStringContainsString('USB ハブ', $json);
    }

    public function testBadShapeUnknownAndDisabledTokensGiveSame404(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $other = $this->place($this->a['cookies'], '別');
        $disabled = $this->share($this->a['cookies'], $other['id']);
        $this->assertSame(200, $this->call('DELETE', "/places/{$other['id']}/share", null, $this->a['cookies'])->status);

        $unknown = $this->freshToken();
        $this->assertNotSame($token, $unknown);
        $cases = [
            substr($token, 0, 31),
            $token . 'A',
            '%' . substr($token, 1),
            substr($token, 0, 31) . '.',
            $unknown,
            $disabled,
        ];
        // 無い経路の 404 と同じ本文
        $expected = $this->call('GET', '/nowhere-at-all');
        $this->assertSame(404, $expected->status);
        foreach ($cases as $bad) {
            $res = $this->shared($bad);
            $this->assertSame(404, $res->status, $bad);
            $this->assertSame($expected->body, $res->body, $bad);
        }
        // 合言葉は、ログにも書かない
        $log = is_file($this->logPath) ? (string) file_get_contents($this->logPath) : '';
        $this->assertStringNotContainsString($token, $log);
        $this->assertStringNotContainsString($unknown, $log);
    }

    public function testSharedHasNoindexAndNoStore(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $res = $this->shared($token);
        $this->assertSame(200, $res->status);
        $this->assertSame('noindex', $res->headers['X-Robots-Tag'] ?? null);
        $this->assertSame('no-store', $res->headers['Cache-Control'] ?? null);

        // 開けないとき（形が違う、無い、無効にされた）の 404 にも付ける
        $this->assertSame(200, $this->call('DELETE', "/places/{$place['id']}/share", null, $this->a['cookies'])->status);
        foreach ([substr($token, 0, 31), $this->freshToken(), $token] as $bad) {
            $gone = $this->shared($bad);
            $this->assertSame(404, $gone->status, $bad);
            $this->assertSame('noindex', $gone->headers['X-Robots-Tag'] ?? null, $bad);
        }
    }

    public function testPlaceListCarriesShareToken(): void
    {
        $home = $this->firstPlaceOf($this->a['id']);
        $place = $this->place($this->a['cookies']);
        $this->assertNull($place['share_token']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $bToken = $this->share($this->b['cookies'], $this->firstPlaceOf($this->b['id']));

        $list = $this->call('GET', '/places', null, $this->a['cookies'])->body['places'];
        $this->assertSame([$home => null, $place['id'] => $token], array_column($list, 'share_token', 'id'));
        $json = json_encode($list, JSON_THROW_ON_ERROR);
        $this->assertStringNotContainsString($bToken, $json);
    }

    public function testSharedGoesWhenPlaceDeleted(): void
    {
        $place = $this->place($this->a['cookies']);
        $token = $this->share($this->a['cookies'], $place['id']);
        $this->assertSame(200, $this->call('DELETE', "/places/{$place['id']}", null, $this->a['cookies'])->status);
        $this->assertNotFound($this->shared($token));
    }

    public function testSharedQueryCountDoesNotGrowWithItems(): void
    {
        $place = $this->place($this->a['cookies']);
        $defs = [];
        for ($i = 0; $i < 30; $i++) {
            $defs[] = $this->insertDefinition($this->a['id'], ['name' => "機器 $i"]);
        }
        $port = $this->pdo->prepare("INSERT INTO definition_ports (definition_id, port_key, label, shape, gender, standard, position) VALUES (?, ?, 'p', 'usb-a', 'male', '', ?)");
        foreach ($defs as $d) {
            for ($k = 0; $k < 4; $k++) {
                $port->execute([$d, bin2hex(random_bytes(8)), $k]);
            }
        }
        $st = $this->pdo->prepare(
            'INSERT INTO items (place_id, definition_id, name, cable_length_cm, created_at, updated_at)
             VALUES (?, ?, NULL, NULL, ?, ?)'
        );
        for ($i = 0; $i < Items::MAX_PER_PLACE; $i++) {
            $st->execute([$place['id'], $defs[$i % 30], '2026-01-01 00:00:00', '2026-01-01 00:00:00']);
        }
        $itemIds = $this->pdo->query('SELECT id, definition_id FROM items ORDER BY id')->fetchAll(\PDO::FETCH_NUM);
        $firstPort = $this->pdo->prepare('SELECT id FROM definition_ports WHERE definition_id = ? ORDER BY position, id LIMIT 1');
        $conn = $this->pdo->prepare(
            'INSERT INTO connections (place_id, a_item_id, a_port_id, b_item_id, b_port_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for ($i = 0; $i < count($itemIds); $i += 2) {
            $ends = [];
            foreach ([$itemIds[$i], $itemIds[$i + 1]] as [$itemId, $defId]) {
                $firstPort->execute([$defId]);
                $ends[] = (int) $itemId;
                $ends[] = (int) $firstPort->fetchColumn();
            }
            $conn->execute([$place['id'], ...$ends, '2026-01-01 00:00:00']);
        }
        $second = $this->diagram($place['id'], 'もう 1 枚');
        foreach ([$this->wholeOf($place['id']), $second] as $d) {
            $this->pdo->prepare('INSERT INTO diagram_items (diagram_id, item_id, x, y) SELECT ?, id, 0, 0 FROM items WHERE place_id = ?')->execute([$d, $place['id']]);
        }
        $this->pdo->prepare('INSERT INTO diagram_lines (diagram_id, connection_id, dx) SELECT ?, id, 8 FROM connections WHERE place_id = ?')
            ->execute([$this->wholeOf($place['id']), $place['id']]);
        $token = $this->share($this->a['cookies'], $place['id']);

        $places = new Places($this->pdo, $this->clock->closure());
        $items = new Items($this->pdo, $this->clock->closure(), $places);
        $rooms = new Rooms($this->pdo, $this->clock->closure(), $places);
        $diagrams = new Diagrams($this->pdo, $this->clock->closure(), $places);
        $graph = new Graph(
            $this->pdo,
            $places,
            $items,
            new Connections($this->pdo, $this->clock->closure(), $places, $items),
            $rooms,
            new Furniture($this->pdo, $this->clock->closure(), $places, $rooms),
            $diagrams,
            new DiagramLines($this->pdo, $places, $diagrams),
        );
        $before = $this->questions();
        $result = $graph->loadShared($token);
        $used = $this->questions() - $before - 1;   // questions() 自身の 1 回を除く
        $this->assertNotNull($result);
        $this->assertCount(300, $result['items']);
        $this->assertCount(30, $result['definitions']);
        $this->assertCount(150, $result['connections']);
        $this->assertCount(600, $result['diagram_items']);
        $this->assertCount(150, $result['diagram_lines']);
        // graph（GraphEndpointTest の上限 12）と同じ +1 まで
        $this->assertLessThanOrEqual(13, $used, "問い合わせ $used 回");
        $this->assertSame($graph->load($place['id'], $this->a['id']), $result);
        $this->assertNull($graph->loadShared($this->freshToken()));
    }

    /** @param array<string,string> $cookies */
    private function share(array $cookies, int $placeId): string
    {
        $res = $this->call('PUT', "/places/$placeId/share", null, $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return (string) $res->body['token'];
    }

    /** @param array<string,string> $cookies */
    private function shared(string $token, array $cookies = []): Response
    {
        return $this->call('GET', "/shared/$token", null, $cookies);
    }

    /**
     * 鍵（Cookie）は付けるが、CSRF のヘッダ（X-Connections-Request）を付けない要求
     * @param array<string,string> $cookies
     */
    private function callWithoutCsrf(string $method, string $path, array $cookies): Response
    {
        ini_set('error_log', $this->logPath);
        $headers = ['host' => \Tests\TestHost::HOST, 'content-type' => 'application/json'];
        return $this->kernel->handle(new Request($method, $path, [], $headers, '', $cookies));
    }

    /** その利用者の鍵の期限（sessions.expires_at） */
    private function sessionExpiresOf(string $who): string
    {
        $user = $who === 'a' ? $this->a : $this->b;
        $st = $this->pdo->prepare('SELECT expires_at FROM sessions WHERE user_id = ?');
        $st->execute([$user['id']]);
        return (string) $st->fetchColumn();
    }

    private function assertNotFound(Response $res): void
    {
        $this->assertError($res, 404, 'NOT_FOUND');
    }

    private function tokenInDb(int $placeId): ?string
    {
        $st = $this->pdo->prepare('SELECT share_token FROM places WHERE id = ?');
        $st->execute([$placeId]);
        $v = $st->fetchColumn();
        return $v === null ? null : (string) $v;
    }

    /** どこにも使われていない、形の正しい合言葉（テストの中で作る） */
    private function freshToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    }

    private function questions(): int
    {
        return (int) $this->pdo->query("SHOW SESSION STATUS LIKE 'Questions'")->fetch(\PDO::FETCH_NUM)[1];
    }
}
