<?php
declare(strict_types=1);

namespace App\Auth;

final class Users
{
    /** @param \Closure(): \DateTimeImmutable $clock */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly \Closure $clock,
    ) {
    }

    /**
     * Google の sub で利用者を作る。あれば email、name、picture_url、last_login_at を更新する。
     * suspended_at と created_at は変えない。同じ sub が同時に来ても 1 行になる。
     *
     * @return array{id:int, email:string, name:string, picture_url:?string, suspended:bool}
     */
    public function upsertFromGoogle(string $sub, string $email, string $name, ?string $pictureUrl): array
    {
        $now = ($this->clock)()->format('Y-m-d H:i:s');
        $this->pdo->prepare(
            'INSERT INTO users (google_sub, email, name, picture_url, created_at, last_login_at) '
            . 'VALUES (?, ?, ?, ?, ?, ?) AS new_row '
            . 'ON DUPLICATE KEY UPDATE email = new_row.email, name = new_row.name, '
            . 'picture_url = new_row.picture_url, last_login_at = new_row.last_login_at',
        )->execute([$sub, $email, $name, $pictureUrl, $now, $now]);

        $st = $this->pdo->prepare(
            'SELECT id, email, name, picture_url, suspended_at FROM users WHERE google_sub = ?',
        );
        $st->execute([$sub]);
        $row = $st->fetch();
        if ($row === false) {
            throw new \RuntimeException('user row not found after upsert');
        }
        return [
            'id' => (int) $row['id'],
            'email' => (string) $row['email'],
            'name' => (string) $row['name'],
            'picture_url' => $row['picture_url'] === null ? null : (string) $row['picture_url'],
            'suspended' => $row['suspended_at'] !== null,
        ];
    }

    public function delete(int $id): void
    {
        $this->pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
    }
}
