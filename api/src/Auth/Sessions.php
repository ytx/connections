<?php
declare(strict_types=1);

namespace App\Auth;

final class Sessions
{
    public const TTL_SECONDS = 2592000; // 30 日

    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    /** 合言葉を返す。テーブルには SHA-256 のハッシュだけを入れる。あわせて期限切れの行を消す */
    public function create(int $userId): string
    {
        $now = ($this->clock)();
        $nowText = $now->format('Y-m-d H:i:s');
        $this->pdo->prepare('DELETE FROM sessions WHERE expires_at <= ?')->execute([$nowText]);

        $token = bin2hex(random_bytes(32));
        $st = $this->pdo->prepare(
            'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
        );
        $st->bindValue(1, self::hash($token), \PDO::PARAM_LOB);
        $st->bindValue(2, $userId, \PDO::PARAM_INT);
        $st->bindValue(3, $nowText);
        $st->bindValue(4, $now->modify('+' . self::TTL_SECONDS . ' seconds')->format('Y-m-d H:i:s'));
        $st->execute();
        return $token;
    }

    /**
     * 期限内で、停止されていない利用者を返す。それ以外は null
     *
     * @return array{id:int, email:string, name:string, picture_url:?string, suspended:bool}|null
     */
    public function findUser(string $token): ?array
    {
        if (!self::wellFormed($token)) {
            return null;
        }
        $st = $this->pdo->prepare(
            'SELECT u.id, u.email, u.name, u.picture_url FROM sessions s '
            . 'JOIN users u ON u.id = s.user_id '
            . 'WHERE s.token_hash = ? AND s.expires_at > ? AND u.suspended_at IS NULL',
        );
        $st->bindValue(1, self::hash($token), \PDO::PARAM_LOB);
        $st->bindValue(2, ($this->clock)()->format('Y-m-d H:i:s'));
        $st->execute();
        $row = $st->fetch();
        if ($row === false) {
            return null;
        }
        return [
            'id' => (int) $row['id'],
            'email' => (string) $row['email'],
            'name' => (string) $row['name'],
            'picture_url' => $row['picture_url'] === null ? null : (string) $row['picture_url'],
            'suspended' => false,
        ];
    }

    /** 無くても誤りにしない */
    public function delete(string $token): void
    {
        if (!self::wellFormed($token)) {
            return;
        }
        $st = $this->pdo->prepare('DELETE FROM sessions WHERE token_hash = ?');
        $st->bindValue(1, self::hash($token), \PDO::PARAM_LOB);
        $st->execute();
    }

    private static function wellFormed(string $token): bool
    {
        return preg_match('/\A[0-9a-f]{64}\z/', $token) === 1;
    }

    private static function hash(string $token): string
    {
        return hash('sha256', $token, true);
    }
}
