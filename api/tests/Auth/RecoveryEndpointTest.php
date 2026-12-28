<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Http\Response;
use App\Kernel;

/** 復元用のキー（POST /account/key、POST /account/restore）と、作りすぎへの備え（回数、上限、片付け） */
final class RecoveryEndpointTest extends AccountCase
{
    private const KEY_PATTERN = '/\Acxk1_[A-Za-z0-9_-]{43}\z/';

    /** @param array<string,string> $cookies */
    private function issueKey(Kernel $k, array $cookies): Response
    {
        return $k->handle($this->req('POST', '/account/key', $cookies));
    }

    /** @param array<string,string> $cookies */
    private function restore(Kernel $k, mixed $key, array $cookies = [], string $ip = self::IP): Response
    {
        return $k->handle($this->req('POST', '/account/restore', $cookies, true, (string) json_encode(['key' => $key]), $ip));
    }

    /** 新しい利用者と、その Cookie @return array{public_id:string, cookies:array<string,string>} */
    private function newUser(Kernel $k, string $ip = self::IP): array
    {
        $res = $this->start($k, [], $ip);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return ['public_id' => $res->body['user']['public_id'], 'cookies' => [self::COOKIE => $this->tokenOf($res)]];
    }

    /** 形は正しいが、だれのものでもないキー */
    private static function strangerKey(): string
    {
        return 'cxk1_' . rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    private function attempts(string $kind): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM account_attempts WHERE kind = ?');
        $st->execute([$kind]);
        return (int) $st->fetchColumn();
    }

    public function testKeyRestoresSameUserInAnotherBrowser(): void
    {
        $k = $this->kernel();
        $u = $this->newUser($k);
        $this->assertFalse($this->me($k, $u['cookies'][self::COOKIE])->body['user']['has_key']);
        $res = $this->issueKey($k, $u['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame(['key'], array_keys($res->body));
        $this->assertMatchesRegularExpression(self::KEY_PATTERN, $res->body['key']);
        $this->assertSame('no-store', $res->headers['Cache-Control'] ?? null);
        $this->assertSame([], $res->cookies);
        $this->assertTrue($this->me($k, $u['cookies'][self::COOKIE])->body['user']['has_key']);
        // サーバは、ハッシュだけを持つ
        $row = $this->pdo->query("SELECT recovery_hash, recovery_created_at FROM users WHERE public_id = '{$u['public_id']}'")->fetch(\PDO::FETCH_ASSOC);
        $this->assertSame(hash('sha256', $res->body['key'], true), $row['recovery_hash']);
        $this->assertSame('2026-01-01 00:00:00', $row['recovery_created_at']);

        // 別のブラウザ（Cookie なし）から復元する。前後の空白と改行は、取ってから比べる
        $this->clock->advance(60);
        $back = $this->restore($k, "  {$res->body['key']}\r\n");
        $this->assertSame(200, $back->status, json_encode($back->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(['user' => ['public_id' => $u['public_id'], 'has_key' => true, 'is_admin' => false, 'draft_ai' => false]], $back->body);
        $token = $this->tokenOf($back);
        $this->assertNotSame($u['cookies'][self::COOKIE], $token);
        foreach (['HttpOnly', 'SameSite=Lax', 'Max-Age=34560000', 'Path=/', '; Secure'] as $attr) {
            $this->assertStringContainsString($attr, $back->cookies[0]);
        }
        $list = $k->handle($this->req('GET', '/places', [self::COOKIE => $token]));
        $this->assertSame(['自宅'], array_column($list->body['places'], 'name'));
        // 前のブラウザの鍵も、そのまま使える。キーは、使っても無効にならない
        $this->assertSame($u['public_id'], $this->me($k, $u['cookies'][self::COOKIE])->body['user']['public_id']);
        $this->assertSame(200, $this->restore($k, $res->body['key'])->status);
        $this->assertSame(1, $this->rows('users'));
        $this->assertSame(3, $this->rows('sessions'));
    }

    public function testSecondKeyReplacesFirstAndKeepsCookie(): void
    {
        $k = $this->kernel();
        $u = $this->newUser($k);
        $first = $this->issueKey($k, $u['cookies'])->body['key'];
        $second = $this->issueKey($k, $u['cookies'])->body['key'];
        $this->assertNotSame($first, $second);
        $this->assertError($this->restore($k, $first), 401, 'INVALID_KEY');
        $this->assertSame($u['public_id'], $this->restore($k, $second)->body['user']['public_id']);
        // 作り直しても、いまの Cookie の鍵は切れない
        $this->assertSame($u['public_id'], $this->me($k, $u['cookies'][self::COOKIE])->body['user']['public_id']);
    }

    public function testKeyNeedsCookieAndCsrfHeader(): void
    {
        $k = $this->kernel();
        $u = $this->newUser($k);
        $this->assertError($this->issueKey($k, []), 401, 'UNAUTHENTICATED');
        $this->assertError($this->issueKey($k, [self::COOKIE => str_repeat('a', 64)]), 401, 'UNAUTHENTICATED');
        $this->assertError($k->handle($this->req('POST', '/account/key', $u['cookies'], false)), 403, 'CSRF');
        $this->assertError($k->handle($this->req('POST', '/account/restore', [], false, '{"key":"x"}')), 403, 'CSRF');
        $this->assertSame(0, (int) $this->pdo->query('SELECT COUNT(*) FROM users WHERE recovery_hash IS NOT NULL')->fetchColumn());
    }

    public function testMalformedKeyIs400WithoutTouchingDb(): void
    {
        $k = $this->kernel();
        $good = self::strangerKey();
        $bodies = [
            '', 'null', '[]', '"cxk1_"', '{}', '{"key":null}', '{"key":1}', '{"key":["x"]}',
            json_encode(['key' => '']),
            json_encode(['key' => 'cxk1_']),
            json_encode(['key' => substr($good, 0, -1)]),
            json_encode(['key' => $good . 'A']),
            json_encode(['key' => 'cxk2_' . substr($good, 5)]),
            json_encode(['key' => 'CXK1_' . substr($good, 5)]),
            json_encode(['key' => 'cxk1_' . str_repeat('+', 43)]),
            json_encode(['key' => 'cxk1_' . str_repeat('A', 42) . '=']),
            // 43 文字目は、下位 2 ビットが 0 の文字だけ（32 バイトの正しい base64url にならない）
            json_encode(['key' => 'cxk1_' . str_repeat('A', 42) . 'B']),
            json_encode(['key' => $good . "\nx"]),
            json_encode(['key' => substr($good, 0, 20) . ' ' . substr($good, 20)]),
        ];
        foreach ($bodies as $body) {
            $res = $k->handle($this->req('POST', '/account/restore', [], true, (string) $body));
            $this->assertSame(400, $res->status, (string) $body);
            $this->assertSame([], $res->cookies);
        }
        $this->assertSame(0, $this->pdoCalls);
        $this->assertSame(0, $this->attempts('restore_fail'));
    }

    public function testRestoreFailuresAreLimitedPerIp(): void
    {
        $k = $this->kernel();
        $u = $this->newUser($k);
        $key = $this->issueKey($k, $u['cookies'])->body['key'];
        for ($i = 0; $i < 10; $i++) {
            $this->assertError($this->restore($k, self::strangerKey(), [], '198.51.100.7'), 401, 'INVALID_KEY');
            $this->clock->advance(60);
        }
        // 11 回目は、正しいキーでも 429
        $res = $this->restore($k, $key, [], '198.51.100.7');
        $this->assertError($res, 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame([], $res->cookies);
        // 429 は数えない
        $this->assertSame(10, $this->attempts('restore_fail'));
        // ほかの IP は通る。成功は数えない
        for ($i = 0; $i < 12; $i++) {
            $this->assertSame(200, $this->restore($k, $key, [], '198.51.100.8')->status);
        }
        $this->assertSame(10, $this->attempts('restore_fail'));
        // 「はじめる」の回数とは別
        $this->assertSame(201, $this->start($k, [], '198.51.100.7')->status);
        // 1 時間たつと、古い失敗から外れていく（最初の失敗から 1 時間）
        $this->clock->advance(3600 - 10 * 60);
        $this->assertSame(200, $this->restore($k, $key, [], '198.51.100.7')->status);
    }

    public function testRestoreReplacesOldCookieOfThisBrowser(): void
    {
        $k = $this->kernel();
        $a = $this->newUser($k);
        $b = $this->newUser($k);
        $keyA = $this->issueKey($k, $a['cookies'])->body['key'];
        // b のブラウザで、a のキーを使う
        $res = $this->restore($k, $keyA, $b['cookies']);
        $this->assertSame(200, $res->status);
        $this->assertSame($a['public_id'], $res->body['user']['public_id']);
        $this->assertCount(1, $res->cookies);
        $this->assertNull($this->me($k, $b['cookies'][self::COOKIE])->body['user']);
        $this->assertSame($a['public_id'], $this->me($k, $this->tokenOf($res))->body['user']['public_id']);
        // a の鍵が 2 つ（元のブラウザと、b のブラウザ）。b の鍵は消えた
        $this->assertSame(2, $this->rows('sessions'));
        $this->assertSame(2, $this->rows('users'));
    }

    public function testKeysOfSuspendedOrDeletedUsersAre401(): void
    {
        $k = $this->kernel();
        $s = $this->newUser($k);
        $keyS = $this->issueKey($k, $s['cookies'])->body['key'];
        $d = $this->newUser($k);
        $keyD = $this->issueKey($k, $d['cookies'])->body['key'];
        $this->pdo->exec("UPDATE users SET suspended_at = '2026-01-01 00:00:00' WHERE public_id = '{$s['public_id']}'");
        $this->assertSame(200, $k->handle($this->req('DELETE', '/account', $d['cookies']))->status);
        $this->assertError($this->restore($k, $keyS), 401, 'INVALID_KEY');
        $this->assertError($this->restore($k, $keyD), 401, 'INVALID_KEY');
        $this->assertSame(2, $this->attempts('restore_fail'));
    }

    public function testStartIsLimitedPerIpPerHourAndDay(): void
    {
        $k = $this->kernel();
        $ip = '203.0.113.5';
        $first = null;
        for ($hour = 0; $hour < 4; $hour++) {
            for ($i = 0; $i < 5; $i++) {
                $res = $this->start($k, [], $ip);
                $this->assertSame(201, $res->status, "$hour:$i");
                $first ??= $this->tokenOf($res);
            }
            // 6 回目は 429。利用者は増えない
            $over = $this->start($k, [], $ip);
            $this->assertError($over, 429, 'TOO_MANY_ATTEMPTS');
            $this->assertSame([], $over->cookies);
            $this->assertSame(($hour + 1) * 5, $this->rows('users'));
            $this->clock->advance(3600);
        }
        // 1 日に 20 回まで（この 1 時間は、まだ 0 回でも）
        $this->assertError($this->start($k, [], $ip), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(20, $this->rows('users'));
        // ほかの IP は通る。鍵を持つブラウザは、数えずに、いまの利用者を返す
        $this->assertSame(201, $this->start($k, [], '203.0.113.6')->status);
        $this->assertSame(200, $this->start($k, [self::COOKIE => $first], $ip)->status);
        $this->assertSame(21, $this->attempts('create'));
        // 最初の作成から 24 時間たつと、また作れる
        $this->clock->advance(20 * 3600);
        $this->assertSame(201, $this->start($k, [], $ip)->status);
    }

    public function testStartLimitsCanBeChangedBySetting(): void
    {
        $k = $this->kernel(['accounts' => ['create_per_hour' => 2, 'create_per_day' => '3']]);
        $ip = '203.0.113.7';
        $this->assertSame(201, $this->start($k, [], $ip)->status);
        $this->assertSame(201, $this->start($k, [], $ip)->status);
        $this->assertError($this->start($k, [], $ip), 429, 'TOO_MANY_ATTEMPTS');
        $this->clock->advance(3600);
        $this->assertSame(201, $this->start($k, [], $ip)->status);
        // 1 日の上限（文字の数でも読む）
        $this->assertError($this->start($k, [], $ip), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(3, $this->rows('users'));
    }

    public function testZeroStartLimitMeansNobodyCanStart(): void
    {
        $k = $this->kernel(['accounts' => ['create_per_hour' => 0]]);
        $this->assertError($this->start($k), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(0, $this->rows('users'));
    }

    /** @return iterable<string, array{mixed}> */
    public static function unreadableLimits(): iterable
    {
        yield '数でない文字' => ['many'];
        yield '負の数' => [-1];
        yield '負の数の文字' => ['-1'];
        yield '小数' => [1.5];
        yield '真偽' => [true];
        yield 'null' => [null];
        yield '配列' => [[100]];
    }

    /** 読めない値は、既定の値（1 時間に 5 回、1 日に 20 回）。緩む側に倒さない */
    #[\PHPUnit\Framework\Attributes\DataProvider('unreadableLimits')]
    public function testUnreadableStartLimitsFallBackToDefaults(mixed $value): void
    {
        $k = $this->kernel(['accounts' => ['create_per_hour' => $value, 'create_per_day' => $value]]);
        $ip = '203.0.113.8';
        for ($i = 0; $i < 5; $i++) {
            $this->assertSame(201, $this->start($k, [], $ip)->status, (string) $i);
        }
        $this->assertError($this->start($k, [], $ip), 429, 'TOO_MANY_ATTEMPTS');
    }

    /** 1 日の値だけが読めないとき：1 日は既定の 20 回（1 時間の値が大きくても、20 回で止まる） */
    public function testUnreadableDayLimitFallsBackToTwentyEvenIfHourIsLarge(): void
    {
        $k = $this->kernel(['accounts' => ['create_per_hour' => 100, 'create_per_day' => 'many']]);
        $ip = '203.0.113.9';
        for ($i = 0; $i < 20; $i++) {
            $this->assertSame(201, $this->start($k, [], $ip)->status, (string) $i);
        }
        $this->assertError($this->start($k, [], $ip), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(20, $this->rows('users'));
    }

    public function testRestoreFailureLimitCanBeChangedBySetting(): void
    {
        $k = $this->kernel(['accounts' => ['restore_fails_per_hour' => '2']]);
        $ip = '198.51.100.20';
        $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 401, 'INVALID_KEY');
        $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 401, 'INVALID_KEY');
        $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 429, 'TOO_MANY_ATTEMPTS');
        $this->clock->advance(3600);
        $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 401, 'INVALID_KEY');
    }

    public function testZeroRestoreFailureLimitMeansNobodyCanRestore(): void
    {
        $k = $this->kernel(['accounts' => ['restore_fails_per_hour' => 0]]);
        $this->assertError($this->restore($k, self::strangerKey()), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(0, $this->attempts('restore_fail'));
    }

    /** 読めない値は、既定の値（1 時間に 10 回）。緩む側に倒さない */
    #[\PHPUnit\Framework\Attributes\DataProvider('unreadableLimits')]
    public function testUnreadableRestoreFailureLimitFallsBackToTen(mixed $value): void
    {
        $k = $this->kernel(['accounts' => ['restore_fails_per_hour' => $value]]);
        $ip = '198.51.100.21';
        for ($i = 0; $i < 10; $i++) {
            $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 401, 'INVALID_KEY');
        }
        $this->assertError($this->restore($k, self::strangerKey(), [], $ip), 429, 'TOO_MANY_ATTEMPTS');
    }

    public function testEmptyIpIsCountedAsOneAddress(): void
    {
        $k = $this->kernel();
        for ($i = 0; $i < 5; $i++) {
            $this->assertSame(201, $this->start($k, [], '')->status);
        }
        $this->assertError($this->start($k, [], ''), 429, 'TOO_MANY_ATTEMPTS');
    }

    public function testClosedAccountsAre403(): void
    {
        $k = $this->kernel(['accounts' => ['open' => false]]);
        $res = $this->start($k);
        $this->assertError($res, 403, 'ACCOUNTS_CLOSED');
        $this->assertSame([], $res->cookies);
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->attempts('create'));
        $this->assertFalse($this->me($k, null)->body['accounts_open']);
        // 閉じていても、復元はできる
        $open = $this->kernel();
        $u = $this->newUser($open);
        $key = $this->issueKey($open, $u['cookies'])->body['key'];
        $this->assertSame(200, $this->restore($k, $key)->status);
    }

    public function testFullAccountsAre403(): void
    {
        $k = $this->kernel(['accounts' => ['max' => 2]]);
        $this->assertTrue($this->me($k, null)->body['accounts_open']);
        // 汎用の定義の持ち主は、数えない
        $this->newUser($k);
        $this->assertTrue($this->me($k, null)->body['accounts_open']);
        $this->newUser($k, '198.51.100.1');
        $this->assertFalse($this->me($k, null)->body['accounts_open']);
        $res = $this->start($k, [], '198.51.100.2');
        $this->assertError($res, 403, 'ACCOUNTS_FULL');
        $this->assertSame([], $res->cookies);
        $this->assertSame(2, $this->rows('users'));
        $this->assertSame(2, $this->attempts('create'));
        // 上限を上げれば、また作れる
        $more = $this->kernel(['accounts' => ['max' => 3]]);
        $this->assertTrue($this->me($more, null)->body['accounts_open']);
        $this->assertSame(201, $this->start($more, [], '198.51.100.2')->status);
    }

    public function testStartSweepsUsersNobodyCanReturnTo(): void
    {
        $k = $this->kernel();
        $orphan = $this->newUser($k);
        $withKey = $this->newUser($k);
        $this->issueKey($k, $withKey['cookies']);
        $alive = $this->newUser($k);
        $old = $this->newUser($k);
        $this->issueKey($k, $old['cookies']);
        // orphan と withKey の鍵を消す（ブラウザのデータを消した）。old は 2 年使っていない
        $this->pdo->exec("DELETE s FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.public_id IN ('{$orphan['public_id']}', '{$withKey['public_id']}')");
        $this->pdo->exec("UPDATE users SET last_seen_at = '2023-12-31 23:59:59' WHERE public_id = '{$old['public_id']}'");
        $this->clock->advance(2 * 3600);
        $this->assertSame(201, $this->start($k, [], '198.51.100.9')->status);
        $left = $this->pdo->query('SELECT public_id FROM users WHERE system_key IS NULL')->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertNotContains($orphan['public_id'], $left);
        $this->assertNotContains($old['public_id'], $left);
        $this->assertContains($withKey['public_id'], $left);
        $this->assertContains($alive['public_id'], $left);
        $this->assertCount(3, $left);
        $this->assertSame(1, (int) $this->pdo->query("SELECT COUNT(*) FROM users WHERE system_key = 'generic'")->fetchColumn());
    }

    public function testNothingSensitiveInResponsesOrLog(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel();
        error_log('canary');
        $ip = '198.51.100.77';
        $u = $this->newUser($k, $ip);
        $keyRes = $this->issueKey($k, $u['cookies']);
        $key = $keyRes->body['key'];
        $responses = [
            $this->restore($k, $key, [], $ip),
            $this->restore($k, $key . "\n", $u['cookies'], $ip),
            $this->restore($k, self::strangerKey(), [], $ip),
            $this->restore($k, $key . 'x', [], $ip),
            $this->me($k, $u['cookies'][self::COOKIE]),
            $this->start($this->kernel(['accounts' => ['open' => false]]), [], $ip),
            $this->start($this->kernel(['accounts' => ['max' => 1]]), [], $ip),
        ];
        for ($i = 0; $i < 10; $i++) {
            $responses[] = $this->restore($k, self::strangerKey(), [], $ip);
        }
        $this->assertSame(429, end($responses)->status);
        $hash = hash('sha256', $key, true);
        $ipHash = hash_hmac('sha256', $ip, 'test-deploy-token', true);
        $secrets = [$key, substr($key, 5), bin2hex($hash), base64_encode($hash), $ip, bin2hex($ipHash), base64_encode($ipHash)];
        foreach ($responses as $res) {
            $text = json_encode([$res->body, $res->headers, $res->cookies]) ?: '';
            foreach ($secrets as $s) {
                $this->assertStringNotContainsString($s, $text);
            }
        }
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('canary', $out);
        foreach ([...$secrets, $hash, $ipHash, $u['public_id'], $u['cookies'][self::COOKIE]] as $s) {
            $this->assertStringNotContainsString($s, $out);
        }
        // IP アドレスは、ハッシュでだけ持つ
        $stored = $this->pdo->query('SELECT DISTINCT ip_hash FROM account_attempts')->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertSame([$ipHash], $stored);
    }

    public function testSweepFailureDoesNotStopStart(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel([], static fn (): \PDO => FailingPdo::open(
            static fn (string $sql): bool => str_starts_with($sql, 'DELETE u FROM users'),
        ));
        $res = $this->start($k);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame(1, $this->rows('users'));
        $out = (string) file_get_contents($log);
        // クラスの名前だけ。例外の文、public_id、IP アドレスは書かない
        $this->assertStringContainsString('RuntimeException', $out);
        $this->assertStringNotContainsString('blocked by test', $out);
        $this->assertStringNotContainsString($res->body['user']['public_id'], $out);
        $this->assertStringNotContainsString(self::IP, $out);
    }

    public function testOldAttemptsArePurgedOutsideTheTransactionAndFailureIsIgnored(): void
    {
        $seen = [];
        $k = $this->kernel([], static function () use (&$seen): \PDO {
            return FailingPdo::open(static function (string $sql, \PDO $pdo) use (&$seen): bool {
                if (str_starts_with($sql, 'DELETE FROM account_attempts')) {
                    $seen[] = $pdo->inTransaction();
                    return true;
                }
                return false;
            });
        });
        $this->assertSame(201, $this->start($k)->status);
        $this->assertError($this->restore($k, self::strangerKey()), 401, 'INVALID_KEY');
        $this->assertSame([false, false], $seen);
        $this->assertSame(1, $this->attempts('create'));
        $this->assertSame(1, $this->attempts('restore_fail'));
    }

    public function testIpv6IsCountedPerSlash64(): void
    {
        $k = $this->kernel();
        foreach (['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:DB8:1:2:abcd::9', '2001:0db8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2:1:2:3:4'] as $ip) {
            $this->assertSame(201, $this->start($k, [], $ip)->status, $ip);
        }
        // 同じ /64 の、まだ使っていないアドレスも、同じに数える
        $this->assertError($this->start($k, [], '2001:db8:1:2:9:9:9:9'), 429, 'TOO_MANY_ATTEMPTS');
        // 別の /64 は、別
        $this->assertSame(201, $this->start($k, [], '2001:db8:1:3::1')->status);
        // IPv4 を包んだ IPv6 は、IPv4 として数える。IPv4 は、アドレスごと
        for ($i = 0; $i < 5; $i++) {
            $this->assertSame(201, $this->start($k, [], $i % 2 === 0 ? '192.0.2.50' : '::ffff:192.0.2.50')->status);
        }
        $this->assertError($this->start($k, [], '::ffff:192.0.2.50'), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertError($this->start($k, [], '192.0.2.50'), 429, 'TOO_MANY_ATTEMPTS');
        $this->assertSame(201, $this->start($k, [], '192.0.2.51')->status);
    }

    public function testMeOfUserWithKeyDoesNotCountUsers(): void
    {
        $u = $this->newUser($this->kernel());
        // 上限 0 でも、利用者の応答は、accounts.open だけで決まる（数えない）
        $full = $this->kernel(['accounts' => ['max' => 0]]);
        $this->assertTrue($this->me($full, $u['cookies'][self::COOKIE])->body['accounts_open']);
        $this->assertFalse($this->me($full, null)->body['accounts_open']);
        $closed = $this->kernel(['accounts' => ['open' => false]]);
        $this->assertFalse($this->me($closed, $u['cookies'][self::COOKIE])->body['accounts_open']);
    }

    public function testMeWithoutCookieWhenDbIsDownIsClosedNot500(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel([], static fn (): \PDO => throw new \PDOException('SQLSTATE[HY000] [2002] Connection refused (db-secret-host)'));
        $res = $this->me($k, null);
        $this->assertSame(200, $res->status);
        $this->assertSame(['user' => null, 'accounts_open' => false], $res->body);
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('PDOException', $out);
        $this->assertStringNotContainsString('db-secret-host', $out);
    }

    public function testEmptyDeployTokenRefusesStartAndRestore(): void
    {
        $log = $this->logPath = $this->dir . '/captured.log';
        $k = $this->kernel(['deploy_token' => '']);
        $res = $this->start($k);
        $this->assertError($res, 503, 'ACCOUNTS_UNAVAILABLE');
        $this->assertSame([], $res->cookies);
        $this->assertError($this->restore($k, self::strangerKey()), 503, 'ACCOUNTS_UNAVAILABLE');
        $this->assertSame(0, $this->rows('users'));
        $this->assertSame(0, $this->rows('account_attempts'));
        $lines = array_values(array_filter(explode("\n", (string) file_get_contents($log))));
        $this->assertCount(2, $lines);
        foreach ($lines as $line) {
            $this->assertStringContainsString('deploy_token', $line);
        }
        // 鍵を持つブラウザの「はじめる」（いまの利用者を返す）は、断らない
        $u = $this->newUser($this->kernel());
        $this->assertSame(200, $this->start($k, $u['cookies'])->status);
    }
}
