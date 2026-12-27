<?php
declare(strict_types=1);

namespace App\Review;

use App\Definitions\Definitions;
use App\Definitions\DefinitionShape;

/**
 * 管理の読み書き（区切り 11）。公開の状態の一覧、管理者が決める、Claude の答えを書く、Claude を呼んだ回数。HTTP のことは知らない。
 * 汎用の定義（いつも公開中）は、対象にしない。
 *
 * ロックの順：状態を書く所は、トランザクションの最初の文で定義の行を FOR UPDATE で押さえ、状態（と、Claude の答えでは中身）を
 * その後に読み直してから書く。Claude を呼ぶ間は、トランザクションも、行のロックも持たない（呼ぶ側の ReviewController）
 *
 * @phpstan-type ReviewRow array{id:int, kind:string, maker:string, model:string, name:string, purchase_url:?string, manual_url:?string, memo:string, width_cm:?float, depth_cm:?float, height_cm:?float, cable_length_cm:?float, ports:list<array{label:string, shape:string, gender:string, standard:string, direction:string}>, publish:array{state:string, reason:?string, decided_by:?string, decided_at:?string, requested_at:?string}, content_hash:string}
 */
final class Reviews
{
    public const PAGE_SIZE = 20;
    /** 一覧に出す状態（公開していないものは、管理者にも見せない） */
    public const STATES = ['pending', 'held', 'rejected', 'published'];

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param Definitions $definitions 中身のハッシュを読み直すのに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly Definitions $definitions,
    ) {
    }

    /**
     * 状態ごとの一覧（1 ページ 20 件）。確認待ちは申し込みの古い順、ほかは決めた日時の新しい順
     *
     * @return list<ReviewRow>
     */
    public function list(string $state, int $page): array
    {
        $order = $state === 'pending'
            ? 'publish_requested_at ASC, id ASC'
            : 'publish_decided_at DESC, id DESC';
        $st = $this->pdo->prepare(sprintf(
            'SELECT id FROM definitions WHERE publish_state = ? AND generic_key IS NULL ORDER BY %s LIMIT %d OFFSET %d',
            $order,
            self::PAGE_SIZE,
            ($page - 1) * self::PAGE_SIZE,
        ));
        $st->execute([$state]);
        $ids = array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
        return $this->rows($ids);
    }

    /** @return array{pending:int, held:int, rejected:int, published:int} 状態ごとの数 */
    public function counts(): array
    {
        $counts = array_fill_keys(self::STATES, 0);
        $st = $this->pdo->query('SELECT publish_state, COUNT(*) AS n FROM definitions WHERE generic_key IS NULL GROUP BY publish_state');
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            if (array_key_exists((string) $r['publish_state'], $counts)) {
                $counts[(string) $r['publish_state']] = (int) $r['n'];
            }
        }
        /** @var array{pending:int, held:int, rejected:int, published:int} */
        return $counts;
    }

    /** @return ReviewRow|null 1 件（汎用の定義は null） */
    public function one(int $id): ?array
    {
        return $this->rows([$id])[0] ?? null;
    }

    /**
     * 管理者が決める。公開していない（持ち主が申し込んでいない・やめた）は NotRequested。
     * 管理者が見た中身のハッシュ（一覧の content_hash）が、行を押さえた後のいまの中身と違えば ContentChanged
     * （見た後に、持ち主が直した。だれも見ていない中身を、公開しない）。
     * publish は理由を消し、reject は理由を書く。決めたのは admin
     *
     * @throws NotRequested
     * @throws ContentChanged
     * @throws \OutOfBoundsException 無い、汎用の定義
     */
    public function decide(int $id, string $seenHash, bool $publish, ?string $reason): void
    {
        $this->transaction(function () use ($id, $seenHash, $publish, $reason): void {
            $state = $this->lockState($id) ?? throw new \OutOfBoundsException('定義がありません');
            if ($state === 'private') {
                throw new NotRequested('公開を申し込まれていません');
            }
            // 行を押さえた後の読み（中身を変える保存も、定義の行を FOR UPDATE で押さえるので、ここで止まる）
            $row = $this->definitions->find($id) ?? throw new \OutOfBoundsException('定義がありません');
            if (!hash_equals(Definitions::contentHash($row), $seenHash)) {
                throw new ContentChanged('見た後に、中身が変わりました');
            }
            $this->writeDecision($id, $publish ? 'published' : 'rejected', $publish ? null : $reason, 'admin');
        });
    }

    /**
     * Claude の答えを書く。定義の行を押さえた後に、まだ確認待ちで、中身のハッシュが見せたものと同じときだけ書く
     *
     * @param 'published'|'rejected'|'held' $state
     * @return bool 書いたら true。持ち主が、見せている間に、直した・やめた・消したなら、書かずに false
     */
    public function applyClaude(int $id, string $shownHash, string $state, ?string $reason): bool
    {
        return $this->transaction(function () use ($id, $shownHash, $state, $reason): bool {
            if ($this->lockState($id) !== 'pending') {
                return false;
            }
            // 行を押さえた後の読み（中身を変える保存も、定義の行を FOR UPDATE で押さえるので、ここで止まる）
            $row = $this->definitions->find($id);
            if ($row === null || !hash_equals($shownHash, Definitions::contentHash($row))) {
                return false;
            }
            $this->writeDecision($id, $state, $reason, 'claude');
            return true;
        });
    }

    /** 直近 24 時間に、Claude を呼んだ回数（失敗も数える） */
    public function callsInLastDay(): int
    {
        $since = $this->now()->modify('-24 hours')->format('Y-m-d H:i:s');
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM review_calls WHERE called_at > ?');
        $st->execute([$since]);
        return (int) $st->fetchColumn();
    }

    /** 呼ぶ前に、1 回を記録する（結果は、後で finishCall で書く）。定義の id も中身も入れない @return int 行の id */
    public function startCall(): int
    {
        $this->pdo->prepare("INSERT INTO review_calls (called_at, result) VALUES (?, 'calling')")
            ->execute([$this->now()->format('Y-m-d H:i:s')]);
        return (int) $this->pdo->lastInsertId();
    }

    public function finishCall(int $callId, string $result, ?int $inputTokens, ?int $outputTokens): void
    {
        $this->pdo->prepare('UPDATE review_calls SET result = ?, input_tokens = ?, output_tokens = ? WHERE id = ?')
            ->execute([$result, $inputTokens, $outputTokens, $callId]);
    }

    /** トランザクションの最初の文。定義の行を押さえて、状態を返す。無い・汎用の定義は null */
    private function lockState(int $id): ?string
    {
        $st = $this->pdo->prepare('SELECT publish_state FROM definitions WHERE id = ? AND generic_key IS NULL FOR UPDATE');
        $st->execute([$id]);
        $v = $st->fetchColumn();
        return $v === false ? null : (string) $v;
    }

    private function writeDecision(int $id, string $state, ?string $reason, string $by): void
    {
        // 申し込みの日時は、そのまま（覆すときも、元の申し込みの日時を残す）
        $this->pdo->prepare(
            'UPDATE definitions SET publish_state = ?, publish_reason = ?, publish_decided_at = ?, publish_decided_by = ? WHERE id = ?'
        )->execute([$state, $reason, $this->now()->format('Y-m-d H:i:s'), $by, $id]);
    }

    /**
     * id の並びのとおりに、一覧の行を作る。汎用の定義は除く
     *
     * @param list<int> $ids
     * @return list<ReviewRow>
     */
    private function rows(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $in = implode(', ', array_fill(0, count($ids), '?'));
        $st = $this->pdo->prepare(
            "SELECT id, kind, maker, model, name, purchase_url, manual_url, memo, width_cm, depth_cm, height_cm, cable_length_cm,
                    publish_state, publish_reason, publish_decided_by, publish_decided_at, publish_requested_at
             FROM definitions WHERE id IN ($in) AND generic_key IS NULL"
        );
        $st->execute($ids);
        $byId = [];
        foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $r) {
            $byId[(int) $r['id']] = $r;
        }
        $ports = array_fill_keys(array_keys($byId), []);
        if ($byId !== []) {
            $in = implode(', ', array_fill(0, count($byId), '?'));
            $st = $this->pdo->prepare(
                "SELECT definition_id, label, shape, gender, standard, direction FROM definition_ports
                 WHERE definition_id IN ($in) ORDER BY definition_id, position, id"
            );
            $st->execute(array_keys($byId));
            foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $p) {
                $port = [];
                foreach (DefinitionShape::PORT_ATTRS as $a) {
                    $port[$a] = (string) $p[$a];
                }
                $ports[(int) $p['definition_id']][] = $port;
            }
        }
        $out = [];
        foreach ($ids as $id) {
            if (!isset($byId[$id])) {
                continue;
            }
            $r = $byId[$id];
            $row = [
                'id' => $id,
                'kind' => (string) $r['kind'],
                'maker' => (string) $r['maker'],
                'model' => (string) $r['model'],
                'name' => (string) $r['name'],
                'purchase_url' => $r['purchase_url'] === null ? null : (string) $r['purchase_url'],
                'manual_url' => $r['manual_url'] === null ? null : (string) $r['manual_url'],
                'memo' => (string) $r['memo'],
            ];
            foreach (DefinitionShape::SIZES as $f) {
                $row[$f] = $r[$f] === null ? null : (float) $r[$f];   // DECIMAL は文字列で返る
            }
            $row['ports'] = $ports[$id];
            $row['publish'] = [
                'state' => (string) $r['publish_state'],
                'reason' => $r['publish_reason'] === null ? null : (string) $r['publish_reason'],
                'decided_by' => $r['publish_decided_by'] === null ? null : (string) $r['publish_decided_by'],
                'decided_at' => self::isoTime($r['publish_decided_at']),
                'requested_at' => self::isoTime($r['publish_requested_at']),
            ];
            // 中身のハッシュ（管理者が決めるとき、見た中身として送り返す）。行と同じ形（ポートの属性）から計算する
            $row['content_hash'] = Definitions::contentHash($row);
            $out[] = $row;
        }
        /** @var list<ReviewRow> */
        return $out;
    }

    /**
     * @template T
     * @param \Closure(): T $fn
     * @return T
     */
    private function transaction(\Closure $fn): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $result = $fn();
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    private function now(): \DateTimeImmutable
    {
        return ($this->clock)()->setTimezone(new \DateTimeZone('UTC'));
    }

    /** DB の 'Y-m-d H:i:s'（UTC）を '2026-01-01T00:00:00Z' に。NULL は null */
    private static function isoTime(mixed $db): ?string
    {
        return $db === null ? null : str_replace(' ', 'T', (string) $db) . 'Z';
    }
}
