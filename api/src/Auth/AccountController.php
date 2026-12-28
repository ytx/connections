<?php
declare(strict_types=1);

namespace App\Auth;

use App\Config;
use App\Draft\DraftCalls;
use App\Draft\DraftSettings;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Places\Places;
use App\Review\ReviewSettings;

/**
 * 利用者（「はじめる」、/me、退会）と、Cookie の鍵。利用者は、ブラウザに保存した鍵だけで見分ける（設計書 5.16）。
 * DB には、必要になるまでつながない
 */
final class AccountController
{
    /** 設定 accounts.max が無いときの、利用者の数の上限 */
    private const DEFAULT_ACCOUNTS_MAX = 1000;

    private ?\PDO $pdo = null;
    /** @var \WeakMap<Request, ?array> リクエストごとの、利用者の答え */
    private \WeakMap $users;
    /** @var \WeakMap<Request, true> 鍵の期限を延ばした（応答で Cookie を出し直す）リクエスト */
    private \WeakMap $renewed;

    /**
     * @param \Closure():\PDO $pdoFactory
     * @param \Closure(): \DateTimeImmutable $clock
     */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        private readonly \Closure $clock,
    ) {
        $this->users = new \WeakMap();
        $this->renewed = new \WeakMap();
    }

    public function me(Request $request): Response
    {
        $user = $this->currentUser($request);
        $public = null;
        if ($user !== null) {
            $public = $this->publicUser($user);
            // /me でだけ、その日の残り（1 人と全体）も見る。上限に達したら、画面は「Claude に作ってもらう」の行を出さない
            $public['draft_ai'] = $public['draft_ai'] && $this->draftRoomFor($user['id']);
        }
        $res = Response::json([
            'user' => $public,
            'accounts_open' => $this->accountsOpenFor($user),
        ]);
        // Cookie があるのに使えないときは、消す
        return ($user === null && $request->cookie($this->cookieName()) !== null) ? $this->clearCookie($res) : $res;
    }

    /** 下書きの回数に、まだ残りがあるか。数えられない（DB の失敗）ときは、500 にせず、false（呼ばせない側） */
    private function draftRoomFor(int $userId): bool
    {
        try {
            return (new DraftCalls($this->pdo(), $this->clock))
                ->hasRoom($userId, DraftSettings::userDailyMax($this->config), DraftSettings::dailyMax($this->config));
        } catch (\Throwable $e) {
            self::logFailure('下書きの回数を数えられません', $e);
            return false;
        }
    }

    /**
     * 新しく始められるか（設定 accounts.open で開いていて、利用者の数が上限に達していない）。
     * 案内の画面でしか使わない値なので、利用者の応答では数えず、設定だけで決める。
     * 数えられない（DB につなげない）ときは、500 にせず、false
     */
    private function accountsOpenFor(?array $user): bool
    {
        if (!$this->accountsOpen()) {
            return false;
        }
        if ($user !== null) {
            return true;
        }
        try {
            return $this->users()->count() < $this->accountsMax();
        } catch (\Throwable $e) {
            self::logFailure('利用者の数を数えられません', $e);
            return false;
        }
    }

    /**
     * 「はじめる」。新しい利用者と、最初の場所（「自宅」と結線図「全体」）と、鍵を作る。
     * すでに使える鍵を持つブラウザなら、作らずに、いまの利用者を返す（200）。
     * 止めている（403 ACCOUNTS_CLOSED）、同じ IP アドレスから作りすぎ（429）、上限に達した（403 ACCOUNTS_FULL）ときは、作らない。
     * 作る前に、だれも戻れない利用者を片付ける。
     * 途中で失敗したら、作った利用者を消してから投げる（Cookie だけが出ることは無い）
     */
    public function start(Request $request): Response
    {
        $current = $this->currentUser($request);
        if ($current !== null) {
            return Response::json(['user' => $this->publicUser($current)]);
        }
        if (!$this->accountsOpen()) {
            throw new HttpError(403, 'ACCOUNTS_CLOSED', 'いまは、新しく始められません');
        }
        $limits = $this->limits();
        try {
            $this->users()->sweep();
        } catch (\Throwable $e) {
            self::logFailure('片付けに失敗しました', $e);
        }
        $this->purgeOldAttempts($limits);
        $created = $this->createCounted($limits, $request->remoteAddr());
        try {
            (new Places($this->pdo(), $this->clock))->ensureFirst($created['id']);
            // 使えなくなった古い鍵は、使い回さずに捨てる
            $old = $this->sessionToken($request);
            if ($old !== null) {
                $this->sessions()->delete($old);
            }
            $token = $this->sessions()->create($created['id']);
        } catch (\Throwable $e) {
            try {
                $this->users()->delete($created['id']);
            } catch (\Throwable) {
                // 後始末の失敗は飲み、元の失敗を投げる（残った利用者は、鍵もキーも無いので、片付けで消える）
            }
            throw $e;
        }
        $user = ['id' => $created['id'], 'public_id' => $created['public_id'], 'has_key' => false, 'suspended' => false];
        return Response::json(['user' => $this->publicUser($user)], 201)
            ->withCookie($this->cookieName(), $token, Sessions::TTL_SECONDS, $this->cookieSecure());
    }

    /**
     * 回数と上限を確かめて、利用者の行を作り、回数を記録する。名前付きのロックは使わず、
     * 数の読みと INSERT を 1 つのトランザクションで行う（同時の「はじめる」で、上限をわずかに超えうることは、許す）
     *
     * @return array{id:int, public_id:string}
     */
    private function createCounted(AccountLimits $limits, string $ip): array
    {
        $pdo = $this->pdo();
        $pdo->beginTransaction();
        try {
            if (!$limits->allowCreate($ip)) {
                throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'しばらくしてから、試してください');
            }
            if ($this->users()->count() >= $this->accountsMax()) {
                throw new HttpError(403, 'ACCOUNTS_FULL', 'いまは、新しく始められません');
            }
            $created = $this->users()->create();
            $limits->recordCreate($ip);
            $pdo->commit();
            return $created;
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    /** 新しい復元用のキーを作って、1 度だけ返す。前のキーは使えなくなる。いまの Cookie の鍵は、そのまま */
    public function issueKey(Request $request): Response
    {
        $user = $this->requireUser($request);
        $key = (new RecoveryKeys($this->pdo(), $this->clock))->issue($user['id'])
            ?? throw new HttpError(401, 'UNAUTHENTICATED', 'ログインが必要です');
        return new Response(200, ['key' => $key], ['Cache-Control' => 'no-store']);
    }

    /**
     * 復元用のキーで、このブラウザを、その利用者にする（新しい鍵の Cookie を出す）。
     * 形が違えば、DB に触れずに 400。同じ IP アドレスから失敗が多すぎれば、正しいキーでも 429。
     * 合わなければ 401（失敗として数える）。このブラウザが持っていた鍵は、消してから替える
     */
    public function restore(Request $request): Response
    {
        $body = $request->json();
        $raw = $body['key'] ?? null;
        $key = is_string($raw) ? RecoveryKeys::normalize($raw) : null;
        if ($key === null) {
            throw new HttpError(400, 'INVALID_KEY_FORMAT', '復元用のキーの形が違います');
        }
        $ip = $request->remoteAddr();
        $limits = $this->limits();
        if (!$limits->allowRestore($ip)) {
            throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'しばらくしてから、試してください');
        }
        $found = (new RecoveryKeys($this->pdo(), $this->clock))->findUser($key);
        if ($found === null) {
            $this->purgeOldAttempts($limits);
            $limits->recordRestoreFailure($ip);
            throw new HttpError(401, 'INVALID_KEY', '復元用のキーが違います');
        }
        $old = $this->sessionToken($request);
        if ($old !== null) {
            $this->sessions()->delete($old);
        }
        $token = $this->sessions()->create($found['id']);
        $this->users()->touch($found['id']);
        $user = ['id' => $found['id'], 'public_id' => $found['public_id'], 'has_key' => true, 'suspended' => false];
        return Response::json(['user' => $this->publicUser($user)])
            ->withCookie($this->cookieName(), $token, Sessions::TTL_SECONDS, $this->cookieSecure());
    }

    /** 退会。利用者と、その場所、定義、鍵を消す */
    public function delete(Request $request): Response
    {
        $user = $this->requireUser($request);
        $this->users()->delete($user['id']);   // sessions、places、definitions は外部キーで一緒に消える
        unset($this->renewed[$request]);
        return $this->clearCookie(Response::json(['ok' => true]));
    }

    /**
     * 鍵の利用者。最初に引いたときに、最後に使った日（1 日に 1 回）と、鍵の期限（残りが 370 日を切ったら）を書く
     *
     * @return array{id:int, public_id:string, has_key:bool, suspended:bool}|null
     */
    public function currentUser(Request $request): ?array
    {
        if ($this->users->offsetExists($request)) {
            return $this->users[$request];
        }
        $token = $this->sessionToken($request);
        $user = $token === null ? null : $this->sessions()->findUser($token);
        if ($user !== null && $token !== null) {
            $this->users()->touch($user['id']);
            if ($this->sessions()->renewIfShort($token)) {
                $this->renewed[$request] = true;
            }
        }
        $this->users[$request] = $user;
        return $user;
    }

    /** @return array{id:int, public_id:string, has_key:bool, suspended:bool} */
    public function requireUser(Request $request): array
    {
        return $this->currentUser($request) ?? throw new HttpError(401, 'UNAUTHENTICATED', 'ログインが必要です');
    }

    /** 鍵の期限を延ばしたリクエストなら、応答に、同じ鍵の Cookie を 400 日で付け直す（Kernel が、応答の前に呼ぶ） */
    public function withRenewedCookie(Request $request, Response $res): Response
    {
        if (!isset($this->renewed[$request])) {
            return $res;
        }
        unset($this->renewed[$request]);
        $token = $this->sessionToken($request);
        return $token === null ? $res : $res->withCookie($this->cookieName(), $token, Sessions::TTL_SECONDS, $this->cookieSecure());
    }

    /**
     * 応答に出す形（内部の id は出さない）。draft_ai（Claude に定義の下書きを作ってもらえるか。ここでは設定だけを見る。その日の残りは、me() で足す）は、全員に出す。
     * review_ai（Claude による確認が使えるか）は、管理者のときだけ足す
     *
     * @return array{public_id:string, has_key:bool, is_admin:bool, draft_ai:bool, review_ai?:bool}
     */
    private function publicUser(array $u): array
    {
        $admin = $this->isAdmin($u['public_id']);
        $out = ['public_id' => $u['public_id'], 'has_key' => $u['has_key'], 'is_admin' => $admin, 'draft_ai' => DraftSettings::enabled($this->config)];
        if ($admin) {
            $out['review_ai'] = ReviewSettings::apiKey($this->config) !== '';
        }
        return $out;
    }

    /** 設定 admin.users（カンマ区切りの public_id）にあれば、管理者。設定が無ければ、だれも管理者でない */
    public function isAdmin(string $publicId): bool
    {
        $admins = array_filter(
            array_map('trim', explode(',', $this->setting('admin.users'))),
            static fn (string $id): bool => $id !== '',
        );
        return in_array($publicId, $admins, true);
    }

    /** 無い設定は '' として扱う */
    private function setting(string $key): string
    {
        try {
            return (string) $this->config->get($key);
        } catch (\OutOfBoundsException) {
            return '';
        }
    }

    /** 設定 accounts.open。無ければ true。読めない値は false（閉じる側に倒す） */
    private function accountsOpen(): bool
    {
        try {
            $v = $this->config->get('accounts.open');
        } catch (\OutOfBoundsException) {
            return true;
        }
        return is_bool($v) ? $v : (filter_var($v, FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE) ?? false);
    }

    /** 設定 accounts.max。無ければ 1000。読めない値は 0（だれも新しく始められない） */
    private function accountsMax(): int
    {
        try {
            $v = $this->config->get('accounts.max');
        } catch (\OutOfBoundsException) {
            return self::DEFAULT_ACCOUNTS_MAX;
        }
        if (is_int($v)) {
            return $v;
        }
        return is_string($v) && preg_match('/\A\d{1,9}\z/', $v) === 1 ? (int) $v : 0;
    }

    /**
     * IP アドレスのハッシュの鍵は、設定の deploy_token。空なら、鍵の無いハッシュで IP アドレスを残さないように、
     * 「はじめる」と「復元する」を 503 で断る（DB にはつながない）
     */
    private function limits(): AccountLimits
    {
        $secret = $this->setting('deploy_token');
        if ($secret === '') {
            error_log('設定 deploy_token が空なので、利用者を作れず、復元もできません');
            throw new HttpError(503, 'ACCOUNTS_UNAVAILABLE', 'いまは、新しく始めることも、復元することもできません');
        }
        return new AccountLimits(
            $this->pdo(),
            $this->clock,
            $secret,
            $this->createLimit('accounts.create_per_hour', AccountLimits::CREATE_PER_HOUR),
            $this->createLimit('accounts.create_per_day', AccountLimits::CREATE_PER_DAY),
            $this->createLimit('accounts.restore_fails_per_hour', AccountLimits::RESTORE_FAILURES_PER_HOUR),
        );
    }

    /**
     * 「はじめる」の回数と、「復元する」の失敗の上限の設定（手元の通しの確認が、同じ IP アドレスから多くの利用者を作り、
     * 古いキーを試すため。本番では書かない）。
     * 無ければ既定の値。読めない値（数でない、負）も既定の値（緩む側に倒さない）。0 は「作れない」「復元できない」
     */
    private function createLimit(string $key, int $default): int
    {
        try {
            $v = $this->config->get($key);
        } catch (\OutOfBoundsException) {
            return $default;
        }
        if (is_int($v)) {
            return $v >= 0 ? $v : $default;
        }
        return is_string($v) && preg_match('/\A\d{1,9}\z/', $v) === 1 ? (int) $v : $default;
    }

    /** 古い回数の行を消す。失敗しても、先へ進む（次に書くときに、また消す） */
    private function purgeOldAttempts(AccountLimits $limits): void
    {
        try {
            $limits->purgeOld();
        } catch (\Throwable $e) {
            self::logFailure('古い回数の行を消せません', $e);
        }
    }

    /** 失敗を、例外のクラスの名前とコードだけで書く（例外の文には、接続先や値が入りうるので書かない） */
    private static function logFailure(string $what, \Throwable $e): void
    {
        error_log(sprintf('%s: %s (%s)', $what, $e::class, (string) $e->getCode()));
    }

    private function cookieSecure(): bool
    {
        return str_starts_with($this->setting('app_url'), 'https://');
    }

    private function cookieName(): string
    {
        return $this->cookieSecure() ? '__Host-cx_session' : 'cx_session';
    }

    /** 形の正しい鍵だけ。他は「鍵なし」 */
    private function sessionToken(Request $request): ?string
    {
        $v = $request->cookie($this->cookieName());
        return ($v !== null && preg_match('/\A[0-9a-f]{64}\z/', $v) === 1) ? $v : null;
    }

    private function clearCookie(Response $res): Response
    {
        return $res->withCookie($this->cookieName(), '', 0, $this->cookieSecure());
    }

    private function pdo(): \PDO
    {
        return $this->pdo ??= ($this->pdoFactory)();
    }

    private function users(): Users
    {
        return new Users($this->pdo(), $this->clock);
    }

    private function sessions(): Sessions
    {
        return new Sessions($this->pdo(), $this->clock);
    }
}
