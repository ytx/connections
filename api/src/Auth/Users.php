<?php
declare(strict_types=1);

namespace App\Auth;

final class Users
{
    private const PUBLIC_ID_LENGTH = 12;
    private const PUBLIC_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
    /** 番号が、すでにある番号と重なったときに、作り直す回数の上限 */
    private const CREATE_ATTEMPTS = 5;
    /** 片付けで、鍵の無い利用者を消すまでの猶予（作ってから 1 時間） */
    private const SWEEP_GRACE_SECONDS = 3600;

    /** @var \Closure(): string */
    private readonly \Closure $publicIds;

    /**
     * @param \Closure(): \DateTimeImmutable $clock
     * @param ?\Closure(): string $publicIds 番号を作る関数（テストで、重なりをまねるときに差し替える）。null なら newPublicId
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
        ?\Closure $publicIds = null,
    ) {
        $this->publicIds = $publicIds ?? self::newPublicId(...);
    }

    /**
     * 新しい利用者を作る（「はじめる」）。public_id は、秘密でない、小文字の英数字 12 文字。
     * すでにある番号に当たったら、作り直す
     *
     * @return array{id:int, public_id:string}
     */
    public function create(): array
    {
        $now = ($this->clock)()->format('Y-m-d H:i:s');
        $st = $this->pdo->prepare('INSERT INTO users (public_id, created_at, last_seen_at) VALUES (?, ?, ?)');
        for ($i = 0; $i < self::CREATE_ATTEMPTS; $i++) {
            $publicId = ($this->publicIds)();
            try {
                $st->execute([$publicId, $now, $now]);
            } catch (\PDOException $e) {
                // 23000 と 1062 は、UNIQUE に当たった。ほかの誤りは、そのまま投げる
                if ($e->getCode() === '23000' && (int) ($e->errorInfo[1] ?? 0) === 1062) {
                    continue;
                }
                throw $e;
            }
            return ['id' => (int) $this->pdo->lastInsertId(), 'public_id' => $publicId];
        }
        throw new \RuntimeException('利用者の番号を作れませんでした');
    }

    /** 小文字の英数字 12 文字。random_bytes から、偏りなく選ぶ */
    public static function newPublicId(): string
    {
        $alphabet = self::PUBLIC_ID_ALPHABET;
        $size = strlen($alphabet);
        $limit = intdiv(256, $size) * $size;   // これ以上のバイトは捨てる（36 で割った余りが偏らないように）
        $out = '';
        while (strlen($out) < self::PUBLIC_ID_LENGTH) {
            foreach (str_split(random_bytes(16)) as $byte) {
                $n = ord($byte);
                if ($n < $limit) {
                    $out .= $alphabet[$n % $size];
                    if (strlen($out) === self::PUBLIC_ID_LENGTH) {
                        break;
                    }
                }
            }
        }
        return $out;
    }

    /** 最後に使った日時を書く。いまの日付（UTC）と、書いてある日付が違うときだけ書く（1 日に 1 回） */
    public function touch(int $id): void
    {
        $now = ($this->clock)();
        $this->pdo->prepare('UPDATE users SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?')
            ->execute([$now->format('Y-m-d H:i:s'), $id, $now->format('Y-m-d') . ' 00:00:00']);
    }

    /** 利用者の数（汎用の定義の持ち主を除く） */
    public function count(): int
    {
        return (int) $this->pdo->query('SELECT COUNT(*) FROM users WHERE system_key IS NULL')->fetchColumn();
    }

    /**
     * 片付け（cron を使わず、「はじめる」のたびに少しずつ）。消すのは、
     * (a) 生きている鍵が 1 つも無く、復元用のキーも無い利用者（もう、だれも戻れない）。
     *     作ってから 1 時間以内の利用者は、鍵を作る前かもしれないので、消さない（「はじめる」の途中と重ならないように）
     * (b) 最後に使ってから 2 年が過ぎた利用者。
     * 汎用の定義の持ち主は、消さない。1 回に $limit 人まで。消すときに条件を確かめ直す（その間に復元された人は消さない）。
     * 1 人ずつ、トランザクションの外で消す（場所、定義、鍵は、外部キーで一緒に消える）
     *
     * @return int 消した人数
     */
    public function sweep(int $limit = 20): int
    {
        $now = ($this->clock)();
        $params = [
            $now->modify('-' . self::SWEEP_GRACE_SECONDS . ' seconds')->format('Y-m-d H:i:s'),
            $now->format('Y-m-d H:i:s'),
            $now->modify('-2 years')->format('Y-m-d H:i:s'),
        ];
        $condition = 'u.system_key IS NULL AND ('
            . '(u.recovery_hash IS NULL AND u.created_at < ? '
            . 'AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?)) '
            . 'OR u.last_seen_at < ?)';
        $find = $this->pdo->prepare('SELECT u.id FROM users u WHERE ' . $condition . ' ORDER BY u.id LIMIT ' . max(0, $limit));
        $find->execute($params);
        $ids = array_map('intval', $find->fetchAll(\PDO::FETCH_COLUMN));
        $delete = $this->pdo->prepare('DELETE u FROM users u WHERE u.id = ? AND ' . $condition);
        $removed = 0;
        foreach ($ids as $id) {
            $delete->execute([$id, ...$params]);
            $removed += $delete->rowCount();
        }
        return $removed;
    }

    /** 利用者と、その場所、定義、鍵を消す（外部キーで一緒に消える）。汎用の定義の持ち主は消さない */
    public function delete(int $id): void
    {
        $this->pdo->prepare('DELETE FROM users WHERE id = ? AND system_key IS NULL')->execute([$id]);
    }
}
