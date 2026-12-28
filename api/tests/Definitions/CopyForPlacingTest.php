<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Definitions\SourceUnavailable;
use App\Definitions\TooManyDefinitions;

/**
 * Definitions::copyForPlacing（区切り 12。取り込んで置くときの、自分の写し）。
 * その定義を取り込み元とする、自分の、隠されていない定義があれば、いちばん古いもの。無ければ、createCopy と同じ検査で写しを作る
 */
final class CopyForPlacingTest extends ApiCase
{
    private Definitions $repo;
    private int $a;
    private int $b;

    protected function setUp(): void
    {
        parent::setUp();
        $this->repo = $this->definitionsRepo();
        $this->a = $this->loginAs('a')['id'];
        $this->b = $this->loginAs('b')['id'];
    }

    private function theirs(string $state = Definitions::PUBLISHED): int
    {
        $id = $this->create($this->loginAs('b')['cookies'])['id'];
        $this->pdo->prepare('UPDATE definitions SET publish_state = ? WHERE id = ?')->execute([$state, $id]);
        return $id;
    }

    private function copyCount(int $sourceId): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM definitions WHERE owner_id = ? AND source_definition_id = ?');
        $st->execute([$this->a, $sourceId]);
        return (int) $st->fetchColumn();
    }

    public function testMakesACopyThenReusesIt(): void
    {
        $theirs = $this->theirs();
        $copy = $this->repo->copyForPlacing($this->a, $theirs);
        $row = $this->repo->find($copy);
        $this->assertNotNull($row);
        $this->assertSame([$this->a, $theirs, 1, 'private'], [$row['owner_id'], $row['source_definition_id'], $row['source_version'], $row['publish_state']]);
        $this->assertSame(['入力', '出力 1'], array_column($row['ports'], 'label'));
        $this->assertSame($copy, $this->repo->copyForPlacing($this->a, $theirs));
        $this->assertSame(1, $this->copyCount($theirs));
        $this->assertSame(1, $this->repo->find($theirs)['import_count'] ?? null);
    }

    public function testGeneric(): void
    {
        (new GenericCatalog($this->pdo, $this->repo))->sync();
        $generic = (int) $this->pdo->query("SELECT MIN(id) FROM definitions WHERE generic_key IS NOT NULL AND kind = 'adapter'")->fetchColumn();
        $copy = $this->repo->copyForPlacing($this->a, $generic);
        $row = $this->repo->find($copy);
        $this->assertNotNull($row);
        // 写しは汎用の印を持たない
        $this->assertSame([$this->a, $generic, false], [$row['owner_id'], $row['source_definition_id'], $row['generic']]);
    }

    public function testOldestVisibleCopyOfAnyKindIsUsed(): void
    {
        $theirs = $this->theirs();
        // 取り込み元がその定義の、自分の定義が 3 つ（いちばん古いものは隠されている）。ケーブルかどうか、ポートの形は見ない
        $hidden = $this->insertDefinition($this->a, ['source_definition_id' => $theirs, 'source_version' => 1, 'hidden_at' => '2026-01-01 00:00:00']);
        $older = $this->insertDefinition($this->a, ['source_definition_id' => $theirs, 'source_version' => 1, 'kind' => 'cable']);
        $this->insertDefinition($this->a, ['source_definition_id' => $theirs, 'source_version' => 1]);
        // ほかの人の写しは使わない
        $this->insertDefinition($this->b, ['source_definition_id' => $theirs, 'source_version' => 1]);
        $this->assertLessThan($older, $hidden);
        $this->assertSame($older, $this->repo->copyForPlacing($this->a, $theirs));
        $this->assertSame(0, $this->repo->find($theirs)['import_count'] ?? null);
    }

    public function testCopyIsUsedEvenIfTheSourceIsNoLongerPublished(): void
    {
        $theirs = $this->theirs();
        $copy = $this->repo->copyForPlacing($this->a, $theirs);
        $this->repo->withdrawPublish($theirs);
        $this->assertSame($copy, $this->repo->copyForPlacing($this->a, $theirs));
    }

    public function testUnavailable(): void
    {
        $sources = [
            $this->theirs('private'), $this->theirs('pending'), $this->theirs('rejected'), $this->theirs('held'),
            $this->insertDefinition($this->b, ['publish_state' => 'published', 'hidden_at' => '2026-01-01 00:00:00']),
            999999,
            // 自分の定義（公開中でも）
            $this->insertDefinition($this->a, ['publish_state' => 'published']),
        ];
        $before = $this->repo->countByOwner($this->a);
        foreach ($sources as $id) {
            try {
                $this->repo->copyForPlacing($this->a, $id);
                $this->fail("$id で誤りにならない");
            } catch (SourceUnavailable) {
                $this->assertFalse($this->pdo->inTransaction());
            }
        }
        $this->assertSame($before, $this->repo->countByOwner($this->a));
    }

    public function testLimit(): void
    {
        $theirs = $this->theirs();
        $withCopy = $this->theirs();
        $copy = $this->repo->copyForPlacing($this->a, $withCopy);
        for ($i = $this->repo->countByOwner($this->a); $i < Definitions::MAX_PER_OWNER; $i++) {
            $this->insertDefinition($this->a);
        }
        try {
            $this->repo->copyForPlacing($this->a, $theirs);
            $this->fail('誤りにならない');
        } catch (TooManyDefinitions) {
            $this->assertSame(0, $this->copyCount($theirs));
        }
        // 写しがあれば、上限でも使える
        $this->assertSame($copy, $this->repo->copyForPlacing($this->a, $withCopy));
    }
}
