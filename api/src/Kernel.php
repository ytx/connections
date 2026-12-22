<?php
declare(strict_types=1);

namespace App;

use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Http\Router;
use App\Ops\HttpGet;
use App\Ops\OpsController;

final class Kernel
{
    private readonly Router $router;

    /** @param \Closure():\PDO $pdoFactory 呼ばれるまでつながない */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        string $privateDir,
        ?\Closure $httpGet = null,
    ) {
        $this->router = new Router();
        $ops = new OpsController($config, $pdoFactory, $privateDir, $httpGet ?? HttpGet::create());
        $this->router->add('POST', '/_ops/migrate', fn (Request $r, array $p): Response => $ops->migrate($r));
        $this->router->add('GET', '/_ops/probe', fn (Request $r, array $p): Response => $ops->probe($r));
        $this->router->add('POST', '/_ops/echo', fn (Request $r, array $p): Response => $ops->echo($r));
        $this->router->add('GET', '/health', fn (Request $r, array $p): Response => $this->health());
    }

    public function handle(Request $request): Response
    {
        try {
            return $this->router->dispatch($request);
        } catch (HttpError $e) {
            return self::error($e->status, $e->errorCode, $e->getMessage());
        } catch (\Throwable $e) {
            // 引数を含むスタックトレースは残さない（接続の引数に DB のパスワードが入りうる）
            error_log(sprintf('%s: %s in %s:%d', $e::class, $e->getMessage(), $e->getFile(), $e->getLine()));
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

    private static function error(int $status, string $code, string $message): Response
    {
        return Response::json(['error' => ['code' => $code, 'message' => $message]], $status);
    }
}
