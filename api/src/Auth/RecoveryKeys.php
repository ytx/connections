<?php
declare(strict_types=1);

namespace App\Auth;

/**
 * 復元用のキー（設計書 5.16）。利用者に 1 つ。`cxk1_` と、ランダムな 32 バイトの base64url（43 文字）。
 * サーバは SHA-256 のハッシュだけを持つので、作るたびに新しいキーになり、前のキーは使えなくなる
 */
final class RecoveryKeys
{
    public const PREFIX = 'cxk1_';
    private const PATTERN = '/\Acxk1_[A-Za-z0-9_-]{43}\z/';

    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    public static function generate(): string
    {
        return self::PREFIX . rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    /**
     * 前後の空白と改行を取り、正しい形なら、そのキーを返す。形が違えば null。
     * 43 文字目は、32 バイトのちょうどの符号になる文字だけを認める（同じバイトに、2 つの書き方を許さない）
     */
    public static function normalize(string $raw): ?string
    {
        $key = trim($raw);
        if (preg_match(self::PATTERN, $key) !== 1) {
            return null;
        }
        $bytes = base64_decode(strtr(substr($key, strlen(self::PREFIX)), '-_', '+/'), true);
        if ($bytes === false || strlen($bytes) !== 32) {
            return null;
        }
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=') === substr($key, strlen(self::PREFIX)) ? $key : null;
    }

    /**
     * 新しいキーを作り、ハッシュを保存して、キーを返す（前のキーは使えなくなる）。
     * 利用者がいない（消えた、汎用の定義の持ち主）ときは、何も書かずに null
     */
    public function issue(int $userId): ?string
    {
        $key = self::generate();
        $st = $this->pdo->prepare('UPDATE users SET recovery_hash = ?, recovery_created_at = ? WHERE id = ? AND system_key IS NULL');
        $st->bindValue(1, self::hash($key), \PDO::PARAM_LOB);
        $st->bindValue(2, ($this->clock)()->format('Y-m-d H:i:s'));
        $st->bindValue(3, $userId, \PDO::PARAM_INT);
        $st->execute();
        return $st->rowCount() === 1 ? $key : null;
    }

    /**
     * キー（normalize の後のもの）の利用者。停止された利用者と、汎用の定義の持ち主は、見つけない
     *
     * @return array{id:int, public_id:string}|null
     */
    public function findUser(string $key): ?array
    {
        $hash = self::hash($key);
        $st = $this->pdo->prepare(
            'SELECT id, public_id, recovery_hash FROM users WHERE recovery_hash = ? AND suspended_at IS NULL AND system_key IS NULL',
        );
        $st->bindValue(1, $hash, \PDO::PARAM_LOB);
        $st->execute();
        $row = $st->fetch(\PDO::FETCH_ASSOC);
        if ($row === false || !hash_equals((string) $row['recovery_hash'], $hash)) {
            return null;
        }
        return ['id' => (int) $row['id'], 'public_id' => (string) $row['public_id']];
    }

    private static function hash(string $key): string
    {
        return hash('sha256', $key, true);
    }
}
