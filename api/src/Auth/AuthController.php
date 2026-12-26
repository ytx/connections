<?php
declare(strict_types=1);

namespace App\Auth;

use App\Config;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Net\HttpFetch;
use App\Places\Places;

/** ログイン、ログアウト、退会。DB には、必要になるまでつながない */
final class AuthController
{
    private ?\PDO $pdo = null;
    /** @var \WeakMap<Request, ?array> */
    private \WeakMap $users;

    /**
     * @param \Closure():\PDO $pdoFactory
     * @param \Closure(): \DateTimeImmutable $clock
     * @param ?\Closure(string,int):array{status:int, body:string, max_age:?int} $httpFetch
     */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        private readonly string $privateDir,
        private readonly \Closure $clock,
        private readonly ?\Closure $httpFetch = null,
    ) {
        $this->users = new \WeakMap();
    }

    public function devLoginEnabled(): bool
    {
        return in_array($this->setting('env'), ['development', 'test'], true);
    }

    public function me(Request $request): Response
    {
        $user = $this->currentUser($request);
        $res = Response::json([
            'user' => $user === null ? null : self::publicUser($user),
            'google_client_id' => $this->setting('google.client_id'),
            'dev_login' => $this->devLoginEnabled(),
        ]);
        // Cookie があるのに使えないときは、消す
        return ($user === null && $request->cookie($this->cookieName()) !== null) ? $this->clearCookie($res) : $res;
    }

    public function google(Request $request): Response
    {
        $clientId = $this->setting('google.client_id');
        if ($clientId === '') {
            throw self::unavailable();
        }
        $credential = self::body($request)['credential'] ?? null;
        if (!is_string($credential) || $credential === '' || strlen($credential) > 4096) {
            throw self::badRequest();
        }
        try {
            $claims = $this->verifier($clientId)->verify($credential);
        } catch (InvalidIdToken) {
            throw new HttpError(401, 'INVALID_CREDENTIAL', 'ログインできませんでした');
        } catch (KeysUnavailable) {
            throw self::unavailable();
        }
        // app: と dev: で始まる識別子は、アプリが自分で使う（汎用の定義の持ち主 app:generic、開発用の入口 dev:）。
        // Google の識別子の形は決めつけず、この 2 つだけを、ほかのトークンの誤りと同じに断る
        if (str_starts_with($claims['sub'], 'app:') || str_starts_with($claims['sub'], 'dev:')) {
            throw new HttpError(401, 'INVALID_CREDENTIAL', 'ログインできませんでした');
        }
        return $this->finishLogin($request, $claims['sub'], $claims['email'], $claims['name'], $claims['picture']);
    }

    /** env が development か test のときだけ、経路がある */
    public function devLogin(Request $request): Response
    {
        $body = self::body($request);
        $email = $body['email'] ?? null;
        $name = $body['name'] ?? null;
        if (
            !is_string($email) || strlen($email) < 3 || strlen($email) > 320
            || !mb_check_encoding($email, 'UTF-8')
            || substr_count($email, '@') !== 1
            || str_starts_with($email, '@') || str_ends_with($email, '@')
            || preg_match('/[\s\x00-\x1f\x7f]/u', $email) !== 0
            || !is_string($name) || !mb_check_encoding($name, 'UTF-8')
            || ($name = trim($name)) === '' || mb_strlen($name, 'UTF-8') > 255
        ) {
            throw self::badRequest();
        }
        $sub = 'dev:' . mb_strtolower($email, 'UTF-8');
        if (strlen($sub) > 255) {
            throw self::badRequest();
        }
        return $this->finishLogin($request, $sub, $email, $name, null);
    }

    public function logout(Request $request): Response
    {
        $token = $this->sessionToken($request);
        if ($token !== null) {
            $this->sessions()->delete($token);
        }
        return $this->clearCookie(Response::json(['ok' => true]));
    }

    public function deleteMe(Request $request): Response
    {
        $user = $this->requireUser($request);
        $this->users()->delete($user['id']);   // sessions は外部キーで一緒に消える
        return $this->clearCookie(Response::json(['ok' => true]));
    }

    /** @return array{id:int, email:string, name:string, picture_url:?string, suspended:bool}|null */
    public function currentUser(Request $request): ?array
    {
        if (isset($this->users[$request]) || $this->users->offsetExists($request)) {
            return $this->users[$request];
        }
        $token = $this->sessionToken($request);
        $user = $token === null ? null : $this->sessions()->findUser($token);
        // 絞り込みは毎回確かめる（後から絞っても、発行済みのセッションが使えなくなる。行は消さない）
        if ($user !== null && !$this->isAllowed($user['email'])) {
            $user = null;
        }
        $this->users[$request] = $user;
        return $user;
    }

    /** @return array{id:int, email:string, name:string, picture_url:?string, suspended:bool} */
    public function requireUser(Request $request): array
    {
        return $this->currentUser($request) ?? throw new HttpError(401, 'UNAUTHENTICATED', 'ログインが必要です');
    }

    private function finishLogin(Request $request, string $sub, string $email, string $name, ?string $picture): Response
    {
        if (!$this->isAllowed($email)) {
            throw new HttpError(403, 'NOT_ALLOWED', 'このアカウントは使えません');
        }
        $user = $this->users()->upsertFromGoogle($sub, $email, $name, $picture);
        if ($user['suspended']) {
            throw new HttpError(403, 'SUSPENDED', 'このアカウントは停止されています');
        }
        $this->ensureFirstPlace($user['id']);
        // 古い Cookie の合言葉は、使い回さずに捨てる
        $old = $this->sessionToken($request);
        if ($old !== null) {
            $this->sessions()->delete($old);
        }
        $token = $this->sessions()->create($user['id']);
        return Response::json(['user' => self::publicUser($user)])
            ->withCookie($this->cookieName(), $token, Sessions::TTL_SECONDS, $this->cookieSecure());
    }

    /**
     * 場所が 1 つも無ければ、最初の場所（「自宅」と結線図「全体」）を作る（区切り 9）。
     * 利用者の行の保存とは別のトランザクション。失敗しても、ログインは続ける（場所の無い利用者は、次のログインで作り直す）。
     * ログには、利用者を特定できる情報（id、名前、メールアドレス）も、例外の文（値が入りうる）も書かない
     */
    private function ensureFirstPlace(int $userId): void
    {
        try {
            (new Places($this->pdo(), $this->clock))->ensureFirst($userId);
        } catch (\Throwable $e) {
            error_log('login: 最初の場所を作れませんでした: ' . get_class($e) . ' ' . $e->getCode());
        }
    }

    private function isAllowed(string $email): bool
    {
        $raw = $this->setting('auth.allowed_emails');
        if ($raw === '') {
            return true;   // 空は「誰でも」。区切りだけの値は「誰も通さない」
        }
        $allowed = array_filter(array_map(
            static fn (string $e): string => mb_strtolower(trim($e), 'UTF-8'),
            explode(',', $raw),
        ), static fn (string $e): bool => $e !== '');
        return in_array(mb_strtolower(trim($email), 'UTF-8'), $allowed, true);
    }

    /**
     * 無い設定は '' として扱う（古い設定ファイルでも、/health と /me は答える）。
     * auth.allowed_emails が無いと「誰でも」になるが、デプロイの道具は必ずこのキーを書く。
     * 無い場合を許すのは、このキーができる前の設定のサーバが答え続けるため。
     */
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

    /** 形の正しい合言葉だけ。他は「ログインしていない」 */
    private function sessionToken(Request $request): ?string
    {
        $v = $request->cookie($this->cookieName());
        return ($v !== null && preg_match('/\A[0-9a-f]{64}\z/', $v) === 1) ? $v : null;
    }

    private function clearCookie(Response $res): Response
    {
        return $res->withCookie($this->cookieName(), '', 0, $this->cookieSecure());
    }

    /** @return array<string,mixed> */
    private static function body(Request $request): array
    {
        try {
            return $request->json();
        } catch (HttpError) {
            throw self::badRequest();
        }
    }

    private static function badRequest(): HttpError
    {
        return new HttpError(400, 'BAD_REQUEST', '送られた内容が正しくありません');
    }

    private static function unavailable(): HttpError
    {
        return new HttpError(503, 'LOGIN_UNAVAILABLE', '現在ログインできません');
    }

    /** @return array{id:int, email:string, name:string, picture_url:?string} */
    private static function publicUser(array $u): array
    {
        return ['id' => $u['id'], 'email' => $u['email'], 'name' => $u['name'], 'picture_url' => $u['picture_url']];
    }

    private function verifier(string $clientId): GoogleIdToken
    {
        $dir = $this->privateDir . '/var';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $keys = new GoogleKeys($this->httpFetch ?? HttpFetch::create(), $dir . '/google-jwks.json', $this->clock);
        return new GoogleIdToken($keys, $clientId, $this->clock);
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
