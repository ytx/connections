<?php
declare(strict_types=1);

namespace App\Auth;

/**
 * 作りすぎへの備え（設計書 5.16）。「はじめる」と「復元する」の失敗を、IP アドレスごとに数える。
 * IP アドレスは、そのままでは持たず、アプリの秘密の値と合わせたハッシュ（HMAC-SHA256）で、2 日だけ持つ。
 * IPv6 は /64 ごとに数える
 */
final class AccountLimits
{
    /** 「はじめる」は、既定で 1 時間に 5 回、1 日に 20 回まで（設定 accounts.create_per_hour・create_per_day で替えられる） */
    public const CREATE_PER_HOUR = 5;
    public const CREATE_PER_DAY = 20;
    /** 「復元する」の失敗は、既定で 1 時間に 10 回まで（設定 accounts.restore_fails_per_hour で替えられる） */
    public const RESTORE_FAILURES_PER_HOUR = 10;
    /** これより古い行は、purgeOld で消す */
    private const KEEP_SECONDS = 2 * 86400;

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param string $secret IP アドレスのハッシュの鍵（設定の deploy_token）
     * @param int $createPerHour 「はじめる」の 1 時間の上限（0 なら作れない）
     * @param int $createPerDay 「はじめる」の 1 日の上限（0 なら作れない）
     * @param int $restoreFailuresPerHour 「復元する」の失敗の 1 時間の上限（0 なら復元できない）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        private readonly string $secret,
        private readonly int $createPerHour = self::CREATE_PER_HOUR,
        private readonly int $createPerDay = self::CREATE_PER_DAY,
        private readonly int $restoreFailuresPerHour = self::RESTORE_FAILURES_PER_HOUR,
    ) {
    }

    public function allowCreate(string $ip): bool
    {
        return $this->countSince('create', $ip, 3600) < $this->createPerHour
            && $this->countSince('create', $ip, 86400) < $this->createPerDay;
    }

    public function allowRestore(string $ip): bool
    {
        return $this->countSince('restore_fail', $ip, 3600) < $this->restoreFailuresPerHour;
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

    /**
     * 2 日より古い行を消す。数えて書くトランザクションの外で呼ぶ
     * （トランザクションの中で created_at の範囲を消すと、索引が無いので、表の全体をロックするため）
     */
    public function purgeOld(): void
    {
        $this->pdo->prepare('DELETE FROM account_attempts WHERE created_at < ?')->execute([$this->ago(self::KEEP_SECONDS)]);
    }

    private function record(string $kind, string $ip): void
    {
        $st = $this->pdo->prepare('INSERT INTO account_attempts (kind, ip_hash, created_at) VALUES (?, ?, ?)');
        $st->bindValue(1, $kind);
        $st->bindValue(2, $this->ipHash($ip), \PDO::PARAM_LOB);
        $st->bindValue(3, ($this->clock)()->format('Y-m-d H:i:s'));
        $st->execute();
    }

    private function ipHash(string $ip): string
    {
        return hash_hmac('sha256', self::bucket($ip), $this->secret, true);
    }

    /**
     * 同じ人として数える単位。IPv4 は、アドレスそのまま。IPv4 を包んだ IPv6（::ffff:a.b.c.d）は、IPv4 として。
     * IPv6 は、/64 に切り詰める（1 人が、同じ /64 の中で、いくらでも別のアドレスに化けられないように）。
     * 形が読めない値（REMOTE_ADDR が無いときの空の文字も）は、そのままの文字で数える
     */
    private static function bucket(string $ip): string
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            return $ip;
        }
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
            return $ip;
        }
        $bin = inet_pton($ip);
        if ($bin === false || strlen($bin) !== 16) {
            return $ip;
        }
        if (str_starts_with($bin, str_repeat("\0", 10) . "\xff\xff")) {
            return (string) inet_ntop(substr($bin, 12));
        }
        return inet_ntop(substr($bin, 0, 8) . str_repeat("\0", 8)) . '/64';
    }

    private function ago(int $seconds): string
    {
        return ($this->clock)()->modify("-$seconds seconds")->format('Y-m-d H:i:s');
    }
}
