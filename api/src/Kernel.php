<?php
declare(strict_types=1);

namespace App;

use App\Auth\AuthController;
use App\Definitions\DefinitionController;
use App\Definitions\Definitions;
use App\Definitions\ImportController;
use App\Http\Guard;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Http\Router;
use App\Ops\HttpGet;
use App\Ops\OpsController;

final class Kernel
{
    private readonly Router $router;
    private readonly AuthController $auth;
    /** @var \Closure(): \PDO 1 回のリクエストの中で、つなぐのは 1 回だけにする */
    private readonly \Closure $sharedPdo;
    private ?\PDO $pdo = null;
    private ?DefinitionController $definitions = null;
    private ?ImportController $imports = null;

    /** @param \Closure():\PDO $pdoFactory 呼ばれるまでつながない */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        string $privateDir,
        ?\Closure $httpGet = null,
        /** @var array{default:string,ini:string}|null アプリが変える前の、ホストのタイムゾーン */
        ?array $serverTimezone = null,
        ?\Closure $httpFetch = null,
        ?\Closure $clock = null,
    ) {
        $this->router = new Router();
        $ops = new OpsController(
            $config,
            $pdoFactory,
            $privateDir,
            $httpGet ?? HttpGet::create(),
            $serverTimezone ?? ['default' => date_default_timezone_get(), 'ini' => (string) ini_get('date.timezone')],
        );
        $this->router->add('POST', '/_ops/migrate', fn (Request $r, array $p): Response => $ops->migrate($r));
        $this->router->add('GET', '/_ops/probe', fn (Request $r, array $p): Response => $ops->probe($r));
        $this->router->add('POST', '/_ops/echo', fn (Request $r, array $p): Response => $ops->echo($r));
        $this->router->add('GET', '/health', fn (Request $r, array $p): Response => $this->health());

        $clock ??= static fn (): \DateTimeImmutable => new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $this->sharedPdo = fn (): \PDO => $this->pdo ??= ($pdoFactory)();
        $auth = $this->auth = new AuthController($config, $this->sharedPdo, $privateDir, $clock, $httpFetch);
        $this->router->add('GET', '/me', fn (Request $r, array $p): Response => $auth->me($r));
        $this->router->add('DELETE', '/me', fn (Request $r, array $p): Response => $auth->deleteMe($r));
        $this->router->add('POST', '/auth/google', fn (Request $r, array $p): Response => $auth->google($r));
        $this->router->add('POST', '/auth/logout', fn (Request $r, array $p): Response => $auth->logout($r));
        if ($auth->devLoginEnabled()) {
            $this->router->add('POST', '/auth/dev-login', fn (Request $r, array $p): Response => $auth->devLogin($r));
        }

        // ログインしていなければ、DB につながずに 401 を返す（Cookie が無いときは、requireUser は DB に触れない）
        $controllers = function () use ($auth, $clock): array {
            if ($this->definitions === null || $this->imports === null) {
                $repo = new Definitions(($this->sharedPdo)(), $clock);
                $this->definitions = new DefinitionController($repo, $auth);
                $this->imports = new ImportController($repo, $auth, $this->definitions);
            }
            return [$this->definitions, $this->imports];
        };
        $definitions = fn (\Closure $call): \Closure => function (Request $r, array $p) use ($call, $auth, $controllers): Response {
            $auth->requireUser($r);
            return $call($controllers()[0], $r, $p);
        };
        $imports = fn (\Closure $call): \Closure => function (Request $r, array $p) use ($call, $auth, $controllers): Response {
            $auth->requireUser($r);
            return $call($controllers()[1], $r, $p);
        };
        $this->router->add('GET', '/definitions', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->list($r)));
        $this->router->add('POST', '/definitions', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->create($r)));
        $this->router->add('GET', '/definitions/{id}', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->show($r, $p['id'])));
        $this->router->add('PUT', '/definitions/{id}', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/definitions/{id}', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('GET', '/catalog', $definitions(fn (DefinitionController $c, Request $r, array $p): Response => $c->catalog($r)));
        $this->router->add('POST', '/definitions/{id}/copy', $imports(fn (ImportController $c, Request $r, array $p): Response => $c->copy($r, $p['id'])));
        $this->router->add('GET', '/definitions/{id}/diff', $imports(fn (ImportController $c, Request $r, array $p): Response => $c->diff($r, $p['id'])));
        $this->router->add('POST', '/definitions/{id}/merge', $imports(fn (ImportController $c, Request $r, array $p): Response => $c->merge($r, $p['id'])));
    }

    /** 後の API が requireUser / currentUser を使うための、1 つだけの AuthController */
    public function auth(): AuthController
    {
        return $this->auth;
    }

    public function handle(Request $request): Response
    {
        try {
            Guard::check($request, (string) $this->config->get('app_url'));
            // 宣言した長さより受け取った本文が短いのは、post_max_size などで本文が捨てられたとき。
            // multipart は PHP が本文を先に読んで php://input が空になるので、判定しない
            $declared = $request->header('Content-Length');
            $multipart = str_starts_with(strtolower($request->header('Content-Type') ?? ''), 'multipart/');
            if (!$multipart && $declared !== null && ctype_digit($declared) && (int) $declared > strlen($request->body)) {
                throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '送られたデータが大きすぎます');
            }
            return $this->router->dispatch($request);
        } catch (HttpError $e) {
            return self::errorResponse($e);
        } catch (\Throwable $e) {
            // 引数を含むスタックトレースは残さない（接続の引数に DB のパスワードが入りうる）
            $line = sprintf('%s: %s in %s:%d', $e::class, $e->getMessage(), $e->getFile(), $e->getLine());
            for ($prev = $e->getPrevious(); $prev !== null; $prev = $prev->getPrevious()) {
                $line .= sprintf(' (previous: %s: %s)', $prev::class, $prev->getMessage());
            }
            error_log(preg_replace('/[\r\n]+/', ' ', $line) ?? $line);
            return self::error(500, 'INTERNAL', 'サーバでエラーが起きました');
        }
    }

    private function health(): Response
    {
        try {
            ($this->pdoFactory)()->query('SELECT 1');
            $db = true;
        } catch (\PDOException $e) {
            error_log('health: DB に接続できません: ' . $e->getMessage());
            $db = false;
        }
        return Response::json(
            ['ok' => $db, 'db' => $db, 'release' => (string) $this->config->get('release')],
            $db ? 200 : 503,
        );
    }

    /** 誤りの応答。`fields` があるときだけ、本文に足す */
    public static function errorResponse(HttpError $e): Response
    {
        $error = ['code' => $e->errorCode, 'message' => $e->getMessage()];
        if ($e->fields !== []) {
            $error['fields'] = $e->fields;
        }
        return Response::json(['error' => $error], $e->status);
    }

    private static function error(int $status, string $code, string $message): Response
    {
        return self::errorResponse(new HttpError($status, $code, $message));
    }
}
