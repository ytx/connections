<?php
declare(strict_types=1);

namespace App\Auth;

use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Places\Places;

/**
 * 利用者（「はじめる」、/me、退会）と、Cookie の鍵。利用者は、ブラウザに保存した鍵だけで見分ける（設計書 5.16）。
 * DB には、必要になるまでつながない
 */
final class AccountController
{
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
        $res = Response::json([
            'user' => $user === null ? null : $this->publicUser($user),
            // 新しく始められるか（設定に結ぶのは Task 2）
            'accounts_open' => true,
        ]);
        // Cookie があるのに使えないときは、消す
        return ($user === null && $request->cookie($this->cookieName()) !== null) ? $this->clearCookie($res) : $res;
    }

    /**
     * 「はじめる」。新しい利用者と、最初の場所（「自宅」と結線図「全体」）と、鍵を作る。
     * すでに使える鍵を持つブラウザなら、作らずに、いまの利用者を返す（200）。
     * 途中で失敗したら、作った利用者を消してから投げる（Cookie だけが出ることは無い）
     */
    public function start(Request $request): Response
    {
        $current = $this->currentUser($request);
        if ($current !== null) {
            return Response::json(['user' => $this->publicUser($current)]);
        }
        $created = $this->users()->create();
        try {
            (new Places($this->pdo(), $this->clock))->ensureFirst($created['id']);
            // 使えなくなった古い鍵は、使い回さずに捨てる
            $old = $this->sessionToken($request);
            if ($old !== null) {
                $this->sessions()->delete($old);
            }
            $token = $this->sessions()->create($created['id']);
        } catch (\Throwable $e) {
            $this->users()->delete($created['id']);
            throw $e;
        }
        $user = ['id' => $created['id'], 'public_id' => $created['public_id'], 'has_key' => false, 'suspended' => false];
        return Response::json(['user' => $this->publicUser($user)], 201)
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

    /** @return array{public_id:string, has_key:bool, is_admin:bool} 応答に出す形（内部の id は出さない） */
    private function publicUser(array $u): array
    {
        return ['public_id' => $u['public_id'], 'has_key' => $u['has_key'], 'is_admin' => $this->isAdmin($u['public_id'])];
    }

    /** 設定 admin.users（カンマ区切りの public_id）にあれば、管理者。設定が無ければ、だれも管理者でない */
    private function isAdmin(string $publicId): bool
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
