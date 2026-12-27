<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Http\Response;

/**
 * 定義の公開の状態（区切り 11）。持ち主が「みんなに公開する」を押すと確認待ちになり、公開中のものだけが、ほかの人に見える。
 * A が持ち主、B がほかの人
 */
final class PublishEndpointTest extends ApiCase
{
    private const STATES = ['private', 'pending', 'published', 'rejected', 'held'];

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

    /** @param array<string,string> $cookies */
    private function publish(array $cookies, int $id): Response
    {
        return $this->call('POST', "/definitions/$id/publish", null, $cookies);
    }

    /** @param array<string,string> $cookies */
    private function unpublish(array $cookies, int $id): Response
    {
        return $this->call('DELETE', "/definitions/$id/publish", null, $cookies);
    }

    /** @return array{publish_state:string, publish_reason:?string, publish_decided_at:?string, publish_decided_by:?string, publish_requested_at:?string} */
    private function state(int $id): array
    {
        $st = $this->pdo->prepare('SELECT publish_state, publish_reason, publish_decided_at, publish_decided_by, publish_requested_at FROM definitions WHERE id = ?');
        $st->execute([$id]);
        $row = $st->fetch(\PDO::FETCH_ASSOC);
        $this->assertIsArray($row);
        return $row;
    }

    /** 状態を、決めた日時・理由つきで直接書く */
    private function setState(int $id, string $state, ?string $reason = null): void
    {
        $decided = in_array($state, ['published', 'rejected', 'held'], true);
        $this->pdo->prepare(
            'UPDATE definitions SET publish_state = ?, publish_reason = ?, publish_decided_at = ?, publish_decided_by = ?, publish_requested_at = ? WHERE id = ?'
        )->execute([
            $state,
            $reason,
            $decided ? '2026-01-01 00:00:00' : null,
            $decided ? 'claude' : null,
            $state === 'private' ? null : '2026-01-01 00:00:00',
            $id,
        ]);
    }

    /** @param array<string,mixed> $detail @return array<string,mixed> PUT の本文（読んだ内容そのまま） */
    private function bodyOf(array $detail): array
    {
        $body = array_intersect_key($detail, array_flip([...DefinitionInput::FIELDS, 'version']));
        $body['ports'] = $detail['ports'];
        return $body;
    }

    /** @param array<string,string> $cookies @param array<string,mixed> $over @return array<string,mixed> */
    private function edit(array $cookies, int $id, array $over): array
    {
        $now = $this->get($cookies, $id);
        $res = $this->call('PUT', "/definitions/$id", array_replace($this->bodyOf($now), $over), $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }

    /** @param array<string,string> $cookies @return array<string,mixed> */
    private function get(array $cookies, int $id): array
    {
        $res = $this->call('GET', "/definitions/$id", null, $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }

    /** @param array<string,string> $cookies @return array<string,mixed> 写しの Detail */
    private function copied(array $cookies, int $id): array
    {
        $res = $this->call('POST', "/definitions/$id/copy", null, $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }

    /** @param array<string,string> $cookies @param array<string,string> $query @return list<int> 探すで見つかる定義の id（1 ページ目） */
    private function catalogIds(array $cookies, array $query = []): array
    {
        $res = $this->call('GET', '/catalog', null, $cookies, $query);
        $this->assertSame(200, $res->status);
        $ids = array_column($res->body['definitions'], 'id');
        sort($ids);
        return $ids;
    }

    /** @param array<string,string> $cookies */
    private function diff(array $cookies, int $id, int $other): Response
    {
        return $this->call('GET', "/definitions/$id/diff", null, $cookies, ['other' => (string) $other]);
    }

    /** @param array<string,string> $cookies @param array<string,mixed> $selection */
    private function merge(array $cookies, int $id, int $version, int $otherId, int $otherVersion, array $selection = []): Response
    {
        return $this->call('POST', "/definitions/$id/merge", array_replace([
            'version' => $version, 'other_id' => $otherId, 'other_version' => $otherVersion,
            'fields' => [], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => [],
        ], $selection), $cookies);
    }

    private function syncGeneric(?array $entries = null): void
    {
        (new GenericCatalog($this->pdo, $this->definitionsRepo(), $entries === null ? null : fn (): array => $entries))->sync();
    }

    private function genericId(string $key): int
    {
        $st = $this->pdo->prepare('SELECT id FROM definitions WHERE generic_key = ?');
        $st->execute([$key]);
        $id = $st->fetchColumn();
        $this->assertNotFalse($id, $key);
        return (int) $id;
    }

    public function testNewDefinitionIsPrivateAndTheOwnerSeesTheState(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->assertSame(['state' => 'private', 'reason' => null], $d['publish']);
        $this->assertSame('publish', array_key_last($d));
        $this->assertSame(['state' => 'private', 'reason' => null], $this->get($this->a['cookies'], $d['id'])['publish']);
        $list = $this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'];
        $this->assertSame(['state' => 'private', 'reason' => null], $list[0]['publish']);
        $this->assertSame('publish', array_key_last($list[0]));
        $this->assertSame([
            'publish_state' => 'private', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null,
        ], $this->state($d['id']));

        // 公開しない理由は、持ち主に出る
        $this->setState($d['id'], 'rejected', '宣伝の文があります');
        $this->assertSame(['state' => 'rejected', 'reason' => '宣伝の文があります'], $this->get($this->a['cookies'], $d['id'])['publish']);
        $list = $this->call('GET', '/definitions', null, $this->a['cookies'])->body['definitions'];
        $this->assertSame(['state' => 'rejected', 'reason' => '宣伝の文があります'], $list[0]['publish']);
    }

    public function testResponsesToOthersHaveNoPublishState(): void
    {
        $theirs = $this->create($this->a['cookies'], ['name' => 'A の']);
        $this->setState($theirs['id'], 'published', '問題ありません');
        $mine = $this->create($this->b['cookies'], ['name' => 'B の']);
        $this->setState($mine['id'], 'published');

        $seen = $this->get($this->b['cookies'], $theirs['id']);
        $this->assertArrayNotHasKey('publish', $seen);
        // 探すの結果には、自分の定義でも入れない
        $found = $this->call('GET', '/catalog', null, $this->b['cookies'])->body['definitions'];
        $this->assertCount(2, $found);
        foreach ($found as $row) {
            $this->assertArrayNotHasKey('publish', $row);
        }
        $diff = $this->diff($this->b['cookies'], $mine['id'], $theirs['id']);
        $this->assertSame(200, $diff->status);
        foreach ([$seen, $found, $diff->body] as $body) {
            $json = (string) json_encode($body, JSON_UNESCAPED_UNICODE);
            $this->assertStringNotContainsString('publish', $json);
            $this->assertStringNotContainsString('問題ありません', $json);
        }
    }

    public function testPublishMovesPrivateToPending(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->clock->advance(60);
        $res = $this->publish($this->a['cookies'], $d['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['definition'], array_keys($res->body));
        $this->assertSame(['state' => 'pending', 'reason' => null], $res->body['definition']['publish']);
        $this->assertSame($res->body['definition'], $this->get($this->a['cookies'], $d['id']));
        $this->assertSame([
            'publish_state' => 'pending', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null,
            'publish_requested_at' => '2026-01-01 00:01:00',
        ], $this->state($d['id']));
        // 版番号と updated_at は変わらない
        $this->assertSame(1, $res->body['definition']['version']);
        $this->assertSame($d['updated_at'], $res->body['definition']['updated_at']);

    }

    public function testRejectedNeedsAContentChangeBeforePublishingAgain(): void
    {
        $r = $this->create($this->a['cookies'], ['name' => '断られた']);
        $this->setState($r['id'], 'rejected', '個人の名前があります');
        $before = $this->state($r['id']);
        $this->clock->advance(60);

        // 中身を変えずに申し込むと、断る（何も変えない）
        $res = $this->publish($this->a['cookies'], $r['id']);
        $this->assertError($res, 409, 'REJECTED_UNCHANGED');
        $this->assertSame('内容を直してから、もう一度、公開を申し込めます', $res->body['error']['message']);
        $this->assertSame($before, $this->state($r['id']));
        // 「公開をやめる」でも、公開していない、には戻らない（やめる → 申し込む、で同じ中身を送れないように）
        $res = $this->unpublish($this->a['cookies'], $r['id']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['state' => 'rejected', 'reason' => '個人の名前があります'], $res->body['definition']['publish']);
        $this->assertSame($before, $this->state($r['id']));
        $this->assertError($this->publish($this->a['cookies'], $r['id']), 409, 'REJECTED_UNCHANGED');
        // 並びだけを変えても、まだ断る
        $this->edit($this->a['cookies'], $r['id'], ['ports' => array_reverse($r['ports'])]);
        $this->assertSame($before, $this->state($r['id']));
        $this->assertError($this->publish($this->a['cookies'], $r['id']), 409, 'REJECTED_UNCHANGED');

        // 中身を直すと、公開していない、に戻り、申し込める
        $edited = $this->edit($this->a['cookies'], $r['id'], ['name' => '直した']);
        $this->assertSame(['state' => 'private', 'reason' => null], $edited['publish']);
        $this->clock->advance(60);
        $res = $this->publish($this->a['cookies'], $r['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['state' => 'pending', 'reason' => null], $res->body['definition']['publish']);
        $this->assertSame([
            'publish_state' => 'pending', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null,
            'publish_requested_at' => '2026-01-01 00:02:00',
        ], $this->state($r['id']));
    }

    public function testPublishKeepsPendingPublishedAndHeld(): void
    {
        foreach (['pending', 'published', 'held'] as $state) {
            $d = $this->create($this->a['cookies'], ['name' => $state]);
            $this->setState($d['id'], $state, $state === 'held' ? '人が見ます' : null);
            $before = $this->state($d['id']);
            $this->clock->advance(60);
            $res = $this->publish($this->a['cookies'], $d['id']);
            $this->assertSame(200, $res->status, $state);
            $this->assertSame($state, $res->body['definition']['publish']['state']);
            $this->assertSame($before, $this->state($d['id']), $state);
        }
    }

    public function testUnpublishReturnsToPrivateAndClearsReasonAndDates(): void
    {
        // 公開しない（rejected）は、やめても変わらない（testRejectedNeedsAContentChangeBeforePublishingAgain）
        foreach (['private', 'pending', 'published', 'held'] as $state) {
            $d = $this->create($this->a['cookies'], ['name' => $state]);
            $this->setState($d['id'], $state, '理由');
            $res = $this->unpublish($this->a['cookies'], $d['id']);
            $this->assertSame(200, $res->status, $state);
            $this->assertSame(['state' => 'private', 'reason' => null], $res->body['definition']['publish']);
            $this->assertSame(1, $res->body['definition']['version']);
            $this->assertSame([
                'publish_state' => 'private', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null,
            ], $this->state($d['id']), $state);
        }
    }

    public function testOnlyTheOwnerCanPublish(): void
    {
        $this->syncGeneric();
        $generic = $this->genericId('cable-hdmi');
        $private = $this->create($this->a['cookies'], ['name' => '非公開']);
        $published = $this->create($this->a['cookies'], ['name' => '公開中']);
        $this->setState($published['id'], 'published');
        $before = $this->pdo->query('SELECT id, publish_state, publish_requested_at FROM definitions ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC);

        foreach (['publish', 'unpublish'] as $op) {
            // 汎用の定義は、だれも変えられない（無いものと同じ）
            $this->assertError($this->$op($this->b['cookies'], $generic), 404, 'NOT_FOUND');
            // ほかの人の、公開していない定義は、あることも教えない
            $this->assertError($this->$op($this->b['cookies'], $private['id']), 404, 'NOT_FOUND');
            // ほかの人の、公開中の定義（見えるもの）は、直せない
            $this->assertError($this->$op($this->b['cookies'], $published['id']), 403, 'FORBIDDEN');
            $this->assertError($this->$op($this->b['cookies'], 999999), 404, 'NOT_FOUND');
            $this->assertError($this->$op([], $private['id']), 401, 'UNAUTHENTICATED');
        }
        $this->assertError($this->call('POST', '/definitions/abc/publish', null, $this->a['cookies']), 404, 'NOT_FOUND');
        $this->assertSame($before, $this->pdo->query('SELECT id, publish_state, publish_requested_at FROM definitions ORDER BY id')->fetchAll(\PDO::FETCH_ASSOC));
    }

    public function testUnchangedCopyCannotBePublished(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        // 写しは、公開の列を写さない
        $this->assertSame(['state' => 'private', 'reason' => null], $c['publish']);
        $this->assertSame([
            'publish_state' => 'private', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null,
        ], $this->state($c['id']));

        $res = $this->publish($this->b['cookies'], $c['id']);
        $this->assertError($res, 409, 'SAME_AS_SOURCE');
        $this->assertSame('取り込み元と同じ内容です。変えてから、公開できます', $res->body['error']['message']);
        $this->assertSame('private', $this->state($c['id'])['publish_state']);

        // 取り込み元の更新を、何も選ばずに取り込んでも（中身は同じ）、まだ断る
        $this->edit($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->publishForTest($orig['id']);
        $this->assertSame(200, $this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 2)->status);
        $this->assertError($this->publish($this->b['cookies'], $c['id']), 409, 'SAME_AS_SOURCE');
        // 並びだけを変えても、まだ断る
        $ports = array_reverse($this->get($this->b['cookies'], $c['id'])['ports']);
        $this->assertSame(1, $this->edit($this->b['cookies'], $c['id'], ['ports' => $ports])['version']);
        $this->assertError($this->publish($this->b['cookies'], $c['id']), 409, 'SAME_AS_SOURCE');

        // 中身を変えると、公開できる
        $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);
        $res = $this->publish($this->b['cookies'], $c['id']);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('pending', $res->body['definition']['publish']['state']);
    }

    public function testUnchangedCopyOfDeletedOrGenericSourceCannotBePublished(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->assertSame(200, $this->call('DELETE', '/definitions/' . $orig['id'], null, $this->a['cookies'])->status);
        // 取り込み元が消えても（source_definition_id は NULL になる）、取り込んだ版を覚えているので、写しと分かる
        $this->assertError($this->publish($this->b['cookies'], $c['id']), 409, 'SAME_AS_SOURCE');

        $this->syncGeneric();
        $g = $this->copied($this->b['cookies'], $this->genericId('cable-hdmi'));
        $this->assertError($this->publish($this->b['cookies'], $g['id']), 409, 'SAME_AS_SOURCE');
        $this->edit($this->b['cookies'], $g['id'], ['name' => '長い HDMI ケーブル']);
        $this->assertSame(200, $this->publish($this->b['cookies'], $g['id'])->status);
    }

    public function testContentChangeReturnsToPending(): void
    {
        foreach (self::STATES as $state) {
            $d = $this->create($this->a['cookies'], ['name' => $state]);
            $this->setState($d['id'], $state, $state === 'rejected' ? '理由' : null);
            $before = $this->state($d['id']);
            $this->clock->advance(60);
            $after = $this->edit($this->a['cookies'], $d['id'], ['memo' => "直した $state"]);
            $this->assertSame(2, $after['version']);
            if (in_array($state, ['pending', 'published', 'held'], true)) {
                $this->assertSame(['state' => 'pending', 'reason' => null], $after['publish'], $state);
                $this->assertSame([
                    'publish_state' => 'pending', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null,
                    'publish_requested_at' => $this->clock->closure()()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'),
                ], $this->state($d['id']), $state);
            } elseif ($state === 'rejected') {
                // 公開しないは、公開していない、に戻る（理由と日時を消す）。もう一度、申し込める
                $this->assertSame(['state' => 'private', 'reason' => null], $after['publish']);
                $this->assertSame([
                    'publish_state' => 'private', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null,
                ], $this->state($d['id']));
            } else {
                $this->assertSame($before, $this->state($d['id']), $state);
                $this->assertSame($state, $after['publish']['state']);
            }
        }
    }

    public function testOrderOnlySaveKeepsTheState(): void
    {
        $d = $this->create($this->a['cookies']);
        $this->setState($d['id'], 'published');
        $before = $this->state($d['id']);
        $after = $this->edit($this->a['cookies'], $d['id'], ['ports' => array_reverse($d['ports'])]);
        $this->assertSame(1, $after['version']);
        $this->assertSame(['出力 1', '入力'], array_column($after['ports'], 'label'));
        $this->assertSame($before, $this->state($d['id']));
        $this->assertSame(['state' => 'published', 'reason' => null], $after['publish']);
    }

    public function testMergeThatChangesContentReturnsToPending(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $c = $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);   // 版番号 2
        $this->setState($c['id'], 'published');
        $this->edit($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->publishForTest($orig['id']);

        // 何も選ばない取り込み（中身は変わらない）は、戻さない
        $res = $this->merge($this->b['cookies'], $c['id'], 2, $orig['id'], 2);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame('published', $this->state($c['id'])['publish_state']);

        $this->clock->advance(60);
        $res = $this->merge($this->b['cookies'], $c['id'], 2, $orig['id'], 2, ['fields' => ['name']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(3, $res->body['definition']['version']);
        $this->assertSame(['state' => 'pending', 'reason' => null], $res->body['definition']['publish']);
        $this->assertSame('2026-01-01 00:01:00', $this->state($c['id'])['publish_requested_at']);

        // 公開しない、になった写しも、取り込みで中身が変わると、公開していない、に戻る
        $this->setState($c['id'], 'rejected', '理由');
        $this->edit($this->a['cookies'], $orig['id'], ['memo' => 'A がまた直した']);
        $this->publishForTest($orig['id']);
        $res = $this->merge($this->b['cookies'], $c['id'], 3, $orig['id'], 3, ['fields' => ['memo']]);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['state' => 'private', 'reason' => null], $res->body['definition']['publish']);
    }

    public function testOwnerSeesOnlyPublishedCopies(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        // ほかの人の、公開していない写しは、取り込み元の持ち主にも見せない
        $this->assertSame([], $this->get($this->a['cookies'], $orig['id'])['copies']);
        foreach (['pending', 'rejected', 'held'] as $state) {
            $this->setState($c['id'], $state);
            $this->assertSame([], $this->get($this->a['cookies'], $orig['id'])['copies'], $state);
        }
        $this->setState($c['id'], 'published');
        $this->assertSame([$c['id']], array_column($this->get($this->a['cookies'], $orig['id'])['copies'], 'id'));
        // 公開をやめると、また見えなくなる
        $this->assertSame(200, $this->unpublish($this->b['cookies'], $c['id'])->status);
        $this->assertSame([], $this->get($this->a['cookies'], $orig['id'])['copies']);
    }

    public function testCatalogShowsOnlyPublished(): void
    {
        $ids = [];
        foreach (self::STATES as $state) {
            $theirs = $this->create($this->a['cookies'], ['name' => "A の $state"]);
            $this->setState($theirs['id'], $state);
            $mine = $this->create($this->b['cookies'], ['name' => "B の $state"]);
            $this->setState($mine['id'], $state);
            $ids[$state] = [$theirs['id'], $mine['id']];
        }
        // 自分の定義も、公開中のものだけ（自分の定義は、自分の一覧で見る）
        $this->assertSame($ids['published'], $this->catalogIds($this->b['cookies']));
        $this->assertSame($ids['published'], $this->catalogIds($this->a['cookies']));
        // 公開中でも、隠されたものは出ない
        $this->pdo->prepare('UPDATE definitions SET hidden_at = ? WHERE id = ?')->execute(['2026-01-01 00:00:00', $ids['published'][0]]);
        $this->assertSame([$ids['published'][1]], $this->catalogIds($this->b['cookies']));
    }

    public function testOthersUnpublishedDefinitionIsNotFound(): void
    {
        $mine = $this->create($this->b['cookies'], ['name' => 'B の']);
        foreach (['private', 'pending', 'rejected', 'held'] as $state) {
            $theirs = $this->create($this->a['cookies'], ['name' => "A の $state"]);
            $this->setState($theirs['id'], $state);
            $this->assertError($this->call('GET', '/definitions/' . $theirs['id'], null, $this->b['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('POST', '/definitions/' . $theirs['id'] . '/copy', null, $this->b['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->diff($this->b['cookies'], $mine['id'], $theirs['id']), 404, 'NOT_FOUND');
            $this->assertError($this->merge($this->b['cookies'], $mine['id'], 1, $theirs['id'], 1, ['fields' => ['name']]), 404, 'NOT_FOUND');
            // 直す・消すも、無いものと同じ
            $this->assertError($this->call('PUT', '/definitions/' . $theirs['id'], $this->bodyOf($theirs), $this->b['cookies']), 404, 'NOT_FOUND');
            $this->assertError($this->call('DELETE', '/definitions/' . $theirs['id'], null, $this->b['cookies']), 404, 'NOT_FOUND');
        }
        $this->assertSame(0, (int) $this->pdo->query('SELECT SUM(import_count) FROM definitions')->fetchColumn());
        $this->assertSame('B の', $this->get($this->b['cookies'], $mine['id'])['name']);
        $this->assertSame(5, $this->rows('definitions'));
    }

    public function testCreateCopyOfUnpublishedSourceThrows(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->setState($orig['id'], 'pending');
        try {
            $this->definitionsRepo()->createCopy($this->b['id'], $orig['id']);
            $this->fail('例外が出ない');
        } catch (\App\Definitions\SourceUnavailable) {
        }
        $this->assertSame(1, $this->rows('definitions'));
        $this->assertSame(0, (int) $this->pdo->query('SELECT import_count FROM definitions')->fetchColumn());
    }

    public function testUnpublishingKeepsExistingCopiesUsable(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $place = $this->call('POST', '/places', ['name' => '自宅 2'], $this->b['cookies'])->body['place'];
        $diagram = (int) $this->pdo->query('SELECT MIN(id) FROM diagrams WHERE place_id = ' . (int) $place['id'])->fetchColumn();
        $item = ['definition_id' => $c['id'], 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null, 'diagram_id' => $diagram];
        $this->assertSame(201, $this->call('POST', "/places/{$place['id']}/items", $item, $this->b['cookies'])->status);

        $this->assertSame(200, $this->unpublish($this->a['cookies'], $orig['id'])->status);

        // 写しは、そのまま。取り込み元は、無いものとして扱う（「更新があります」を出さない）
        $after = $this->get($this->b['cookies'], $c['id']);
        $this->assertNull($after['source']);
        $this->assertSame($c['ports'], $after['ports']);
        $this->assertSame($c['name'], $after['name']);
        $list = $this->call('GET', '/definitions', null, $this->b['cookies'])->body['definitions'];
        $this->assertNull(array_column($list, 'source', 'id')[$c['id']]);
        $this->assertError($this->diff($this->b['cookies'], $c['id'], $orig['id']), 404, 'NOT_FOUND');
        $this->assertError($this->merge($this->b['cookies'], $c['id'], 1, $orig['id'], 1), 404, 'NOT_FOUND');
        $this->assertError($this->call('POST', '/definitions/' . $orig['id'] . '/copy', null, $this->b['cookies']), 404, 'NOT_FOUND');
        $this->assertSame([], $this->catalogIds($this->b['cookies']));

        // 写しは、直せるし、置ける
        $this->edit($this->b['cookies'], $c['id'], ['memo' => 'B のメモ']);
        $this->assertSame(201, $this->call('POST', "/places/{$place['id']}/items", $item, $this->b['cookies'])->status);
        $content = $this->call('GET', "/places/{$place['id']}/graph", null, $this->b['cookies']);
        $this->assertSame(200, $content->status);
        $this->assertSame(2, (int) $this->pdo->query('SELECT COUNT(*) FROM items WHERE definition_id = ' . (int) $c['id'])->fetchColumn());

        // もう一度公開されると、取り込み元として見える
        $this->publishForTest($orig['id']);
        $this->assertSame($orig['id'], $this->get($this->b['cookies'], $c['id'])['source']['id']);
    }

    public function testPendingAfterEditHidesFromCatalogAndUpdatesUntilPublishedAgain(): void
    {
        $orig = $this->create($this->a['cookies']);
        $this->publishForTest($orig['id']);
        $c = $this->copied($this->b['cookies'], $orig['id']);
        $this->edit($this->a['cookies'], $orig['id'], ['name' => '直した']);
        $this->assertSame('pending', $this->state($orig['id'])['publish_state']);

        $this->assertNotContains($orig['id'], $this->catalogIds($this->b['cookies']));
        $this->assertNull($this->get($this->b['cookies'], $c['id'])['source']);
        $list = $this->call('GET', '/definitions', null, $this->b['cookies'])->body['definitions'];
        $this->assertNull(array_column($list, 'source', 'id')[$c['id']]);

        $this->publishForTest($orig['id']);
        $this->assertContains($orig['id'], $this->catalogIds($this->b['cookies']));
        $expected = ['id' => $orig['id'], 'version' => 1, 'latest_version' => 2, 'has_update' => true, 'generic' => false];
        $this->assertSame($expected, $this->get($this->b['cookies'], $c['id'])['source']);
        $list = $this->call('GET', '/definitions', null, $this->b['cookies'])->body['definitions'];
        $this->assertSame($expected, array_column($list, 'source', 'id')[$c['id']]);
    }

    public function testOwnDefinitionIsVisibleAndEditableInEveryState(): void
    {
        foreach (self::STATES as $state) {
            $d = $this->create($this->a['cookies'], ['name' => $state]);
            $this->setState($d['id'], $state);
            $this->assertSame($state, $this->get($this->a['cookies'], $d['id'])['publish']['state']);
            $this->edit($this->a['cookies'], $d['id'], ['name' => "$state 直した"]);
            $this->assertSame(200, $this->call('DELETE', '/definitions/' . $d['id'], null, $this->a['cookies'])->status);
        }
        $this->assertSame(0, $this->rows('definitions'));
    }

    public function testGenericIsAlwaysPublished(): void
    {
        $entries = GenericCatalog::entries();
        $this->syncGeneric($entries);
        $total = count($entries);
        $this->assertSame($total, (int) $this->pdo->query("SELECT COUNT(*) FROM definitions WHERE generic_key IS NOT NULL AND publish_state = 'published'")->fetchColumn());
        $this->assertContains($this->genericId('cable-hdmi'), $this->catalogIds($this->a['cookies'], ['q' => 'HDMI']));

        // 一覧を変えて作り直しても（版番号が上がる）、公開中のまま。足したものも、公開中
        foreach ($entries as &$e) {
            if ($e['key'] === 'cable-hdmi') {
                $e['input']['memo'] = '直した';
            }
        }
        unset($e);
        $first = $entries[0];
        $entries[] = ['key' => 'cable-new-test', 'input' => $first['input']];
        $this->syncGeneric($entries);
        $hdmi = $this->genericId('cable-hdmi');
        $this->assertSame(2, (int) $this->pdo->query("SELECT version FROM definitions WHERE id = $hdmi")->fetchColumn());
        $this->assertSame(['published'], array_values(array_unique($this->pdo->query('SELECT publish_state FROM definitions WHERE generic_key IS NOT NULL')->fetchAll(\PDO::FETCH_COLUMN))));
        $this->assertSame(
            ['publish_state' => 'published', 'publish_reason' => null, 'publish_decided_at' => null, 'publish_decided_by' => null, 'publish_requested_at' => null],
            $this->state($hdmi),
        );
        $this->assertContains($this->genericId('cable-new-test'), $this->catalogIds($this->a['cookies'], ['q' => 'HDMI']));
    }

    public function testContentForReviewAndHash(): void
    {
        $repo = $this->definitionsRepo();
        $d = $this->create($this->a['cookies']);
        $content = $repo->contentForReview($d['id']);
        $this->assertSame([
            'kind' => 'device', 'maker' => 'Anker', 'model' => 'A8381', 'name' => 'USB ハブ',
            'purchase_url' => 'https://example.com/buy', 'manual_url' => null, 'memo' => "机の下\n左側",
            'width_cm' => 12.5, 'depth_cm' => 4.0, 'height_cm' => null, 'cable_length_cm' => null,
            'ports' => [
                ['label' => '入力', 'shape' => 'usb-c', 'gender' => 'female', 'standard' => 'USB 3.2', 'direction' => 'in'],
                ['label' => '出力 1', 'shape' => 'usb-a', 'gender' => 'female', 'standard' => '', 'direction' => 'none'],
            ],
        ], $content);
        $this->assertNull($repo->contentForReview(999999));

        $hash = Definitions::contentHash($content);
        $this->assertMatchesRegularExpression('/\A[0-9a-f]{64}\z/', $hash);
        // 行（find）からでも、同じ値。id、持ち主、日時、版番号、公開の列、ポートのキーは入らない
        $row = $repo->find($d['id']);
        $this->assertNotNull($row);
        $this->assertSame($hash, Definitions::contentHash($row));
        // キーの順が違っても、同じ値
        $shuffled = array_reverse($content, true);
        $shuffled['ports'] = array_map(static fn (array $p): array => array_reverse($p, true), $content['ports']);
        $this->assertSame($hash, Definitions::contentHash($shuffled));

        // 同じ中身の、ほかの人の定義も、同じ値
        $other = $this->create($this->b['cookies']);
        $this->clock->advance(3600);
        $this->setState($other['id'], 'rejected', '理由');
        $this->assertSame($hash, Definitions::contentHash($repo->contentForReview($other['id']) ?? []));

        // 中身を変えると、違う値。版番号が上がったものを元に戻すと、同じ値
        $edited = $this->edit($this->a['cookies'], $d['id'], ['memo' => '直した']);
        $this->assertNotSame($hash, Definitions::contentHash($repo->contentForReview($d['id']) ?? []));
        $this->edit($this->a['cookies'], $d['id'], ['memo' => "机の下\n左側"]);
        $this->assertSame($hash, Definitions::contentHash($repo->contentForReview($d['id']) ?? []));
        $this->assertSame(2, $edited['version']);
        foreach (['width_cm' => 12.6, 'manual_url' => 'https://example.com/m'] as $field => $value) {
            $this->assertNotSame($hash, Definitions::contentHash([$field => $value] + $content), $field);
        }
        $changedPort = $content;
        $changedPort['ports'][1]['direction'] = 'out';
        $this->assertNotSame($hash, Definitions::contentHash($changedPort));
    }
}
