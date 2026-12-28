<?php
declare(strict_types=1);

namespace App\Auth;

final class Sessions
{
    /** 鍵の期限。400 日（ブラウザが Cookie に認める上限） */
    public const TTL_SECONDS = 34560000;
    /** 残りがこれを切ったら、期限を延ばして出し直す（370 日） */
    public const RENEW_BELOW_SECONDS = 31968000;

    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    /** 鍵を返す。テーブルには SHA-256 のハッシュだけを入れる。あわせて期限切れの行を消す */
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
     * 期限内で、停止されていない利用者を返す。それ以外は null。
     * 汎用の定義の持ち主（system_key のある行）は、鍵を持てないので、行があっても返さない
     *
     * @return array{id:int, public_id:string, has_key:bool, suspended:bool}|null
     */
    public function findUser(string $token): ?array
    {
        if (!self::wellFormed($token)) {
            return null;
        }
        $st = $this->pdo->prepare(
            'SELECT u.id, u.public_id, u.recovery_hash IS NOT NULL AS has_key FROM sessions s '
            . 'JOIN users u ON u.id = s.user_id '
            . 'WHERE s.token_hash = ? AND s.expires_at > ? AND u.suspended_at IS NULL AND u.system_key IS NULL',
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
            'public_id' => (string) $row['public_id'],
            'has_key' => (int) $row['has_key'] === 1,
            'suspended' => false,
        ];
    }

    /**
     * 期限内の鍵の残りが 370 日を切っていたら、いまから 400 日に延ばす。延ばしたら true（Cookie を出し直す）。
     * 期限の切れた鍵は、延ばさない
     */
    public function renewIfShort(string $token): bool
    {
        if (!self::wellFormed($token)) {
            return false;
        }
        $now = ($this->clock)();
        $st = $this->pdo->prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? AND expires_at < ?');
        $st->bindValue(1, $now->modify('+' . self::TTL_SECONDS . ' seconds')->format('Y-m-d H:i:s'));
        $st->bindValue(2, self::hash($token), \PDO::PARAM_LOB);
        $st->bindValue(3, $now->format('Y-m-d H:i:s'));
        $st->bindValue(4, $now->modify('+' . self::RENEW_BELOW_SECONDS . ' seconds')->format('Y-m-d H:i:s'));
        $st->execute();
        return $st->rowCount() > 0;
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
