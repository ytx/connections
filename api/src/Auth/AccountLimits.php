<?php
declare(strict_types=1);

namespace App\Auth;

/**
 * 作りすぎへの備え（設計書 5.16）。「はじめる」と「復元する」の失敗を、IP アドレスごとに数える。
 * IP アドレスは、そのままでは持たず、アプリの秘密の値と合わせたハッシュ（HMAC-SHA256）で、2 日だけ持つ
 */
final class AccountLimits
{
    /** 「はじめる」は、1 時間に 5 回、1 日に 20 回まで */
    public const CREATE_PER_HOUR = 5;
    public const CREATE_PER_DAY = 20;
    /** 「復元する」の失敗は、1 時間に 10 回まで */
    public const RESTORE_FAILURES_PER_HOUR = 10;
    /** これより古い行は、書くときに消す */
    private const KEEP_SECONDS = 2 * 86400;

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param string $secret IP アドレスのハッシュの鍵（設定の deploy_token）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly string $secret,
    ) {
    }

    public function allowCreate(string $ip): bool
    {
        return $this->countSince('create', $ip, 3600) < self::CREATE_PER_HOUR
            && $this->countSince('create', $ip, 86400) < self::CREATE_PER_DAY;
    }

    public function allowRestore(string $ip): bool
    {
        return $this->countSince('restore_fail', $ip, 3600) < self::RESTORE_FAILURES_PER_HOUR;
    }

    public function recordCreate(string $ip): void
    {
        $this->record('create', $ip);
    }

    public function recordRestoreFailure(string $ip): void
    {
        $this->record('restore_fail', $ip);
    }

    /** 直近の $seconds 秒（ちょうど $seconds 秒前は含まない）の回数 */
    private function countSince(string $kind, string $ip, int $seconds): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM account_attempts WHERE kind = ? AND ip_hash = ? AND created_at > ?');
        $st->bindValue(1, $kind);
        $st->bindValue(2, $this->ipHash($ip), \PDO::PARAM_LOB);
        $st->bindValue(3, $this->ago($seconds));
        $st->execute();
        return (int) $st->fetchColumn();
    }

    private function record(string $kind, string $ip): void
    {
        $this->pdo->prepare('DELETE FROM account_attempts WHERE created_at < ?')->execute([$this->ago(self::KEEP_SECONDS)]);
        $st = $this->pdo->prepare('INSERT INTO account_attempts (kind, ip_hash, created_at) VALUES (?, ?, ?)');
        $st->bindValue(1, $kind);
        $st->bindValue(2, $this->ipHash($ip), \PDO::PARAM_LOB);
        $st->bindValue(3, ($this->clock)()->format('Y-m-d H:i:s'));
        $st->execute();
    }

    /** IP アドレスが空（REMOTE_ADDR が無い）ときも、空の文字として、同じに数える */
    private function ipHash(string $ip): string
    {
        return hash_hmac('sha256', $ip, $this->secret, true);
    }

    private function ago(int $seconds): string
    {
        return ($this->clock)()->modify("-$seconds seconds")->format('Y-m-d H:i:s');
    }
}
