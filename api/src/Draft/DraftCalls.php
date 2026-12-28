<?php
declare(strict_types=1);

namespace App\Draft;

/**
 * 下書きのために Claude を呼んだ回数（テーブル draft_calls。区切り 12）。入力の文と、Claude の答えは、持たない。
 * 数えるのは、直近 24 時間。失敗も数える。公開の確認の回数（review_calls）とは、別に数える
 */
final class DraftCalls
{
    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    /**
     * 上限の内なら、呼ぶ前に 1 回を記録して、その行の id を返す。上限に達していれば、記録せずに null。
     *
     * 同じ人の同時の要求で 1 人の上限を超えないように、トランザクションの最初の文で利用者の行を FOR UPDATE で押さえ、
     * その後に数え（REPEATABLE READ でも、ロックの後の最初の読みなので、先にコミットした行が見える）、行を足してからコミットする。
     * Claude を待つ間は、トランザクションもロックも持たない（結果とトークンは、後から finish で、その行に書く）。
     * 全体の上限は、利用者をまたぐロックを取らないので、別の人の同時の要求で、わずかに超えうる（許す。設計書 6.6 節と同じ考え）
     */
    public function reserve(int $userId, int $userMax, int $totalMax): ?int
    {
        $now = $this->now();
        $since = $now->modify('-24 hours')->format('Y-m-d H:i:s');
        $this->pdo->beginTransaction();
        try {
            $st = $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE');
            $st->execute([$userId]);
            if ($st->fetchColumn() === false) {
                throw new \OutOfBoundsException('利用者がいません');
            }
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM draft_calls WHERE user_id = ? AND called_at > ?');
            $st->execute([$userId, $since]);
            if ((int) $st->fetchColumn() >= $userMax) {
                $this->pdo->rollBack();
                return null;
            }
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM draft_calls WHERE called_at > ?');
            $st->execute([$since]);
            if ((int) $st->fetchColumn() >= $totalMax) {
                $this->pdo->rollBack();
                return null;
            }
            $this->pdo->prepare("INSERT INTO draft_calls (user_id, called_at, result) VALUES (?, ?, 'calling')")
                ->execute([$userId, $now->format('Y-m-d H:i:s')]);
            $id = (int) $this->pdo->lastInsertId();
            $this->pdo->commit();
            return $id;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /** 呼んだ回の結果（結果の種類と、トークンの数）を書く */
    public function finish(int $callId, string $result, ?int $inputTokens, ?int $outputTokens): void
    {
        $this->pdo->prepare('UPDATE draft_calls SET result = ?, input_tokens = ?, output_tokens = ? WHERE id = ?')
            ->execute([$result, $inputTokens, $outputTokens, $callId]);
    }

    private function now(): \DateTimeImmutable
    {
        return ($this->clock)()->setTimezone(new \DateTimeZone('UTC'));
    }
}
