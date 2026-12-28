<?php
declare(strict_types=1);

namespace App;

use App\Auth\AccountController;
use App\Claude\ClaudeClient;
use App\Definitions\DefinitionController;
use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Definitions\ImportController;
use App\Draft\DraftCalls;
use App\Draft\DraftController;
use App\Http\Guard;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Http\Router;
use App\Ops\HttpGet;
use App\Ops\OpsController;
use App\Places\AutoCable;
use App\Places\ConnectionController;
use App\Places\Connections;
use App\Places\Graph;
use App\Places\ItemController;
use App\Places\Items;
use App\Places\PlaceController;
use App\Places\Places;
use App\Places\Furniture;
use App\Places\FurnitureController;
use App\Places\Placement;
use App\Places\PlacementController;
use App\Places\DiagramController;
use App\Places\DiagramItemController;
use App\Places\DiagramLineController;
use App\Places\DiagramLines;
use App\Places\DiagramItems;
use App\Places\Diagrams;
use App\Places\RoomController;
use App\Places\ShareController;
use App\Places\Rooms;
use App\Review\ReviewController;
use App\Review\Reviews;

final class Kernel
{
    private readonly Router $router;
    private readonly AccountController $auth;
    /** @var \Closure(): \PDO 1 回のリクエストの中で、つなぐのは 1 回だけにする */
    private readonly \Closure $sharedPdo;
    private ?\PDO $pdo = null;

    /** @param \Closure():\PDO $pdoFactory 呼ばれるまでつながない */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        string $privateDir,
        ?\Closure $httpGet = null,
        /** @var array{default:string,ini:string}|null アプリが変える前の、ホストのタイムゾーン */
        ?array $serverTimezone = null,
        ?\Closure $clock = null,
        /** @var ?\Closure(): list<array{key:string, input:array<string,mixed>}> 汎用の定義の一覧（テストで差し替える）。null ならファイルの一覧 */
        ?\Closure $genericEntries = null,
        /** @var ?\Closure(string, array<string,string>, string, int): array{status:int, body:string, request_id?:?string} Claude を呼ぶ POST（テストで差し替える）。null なら curl */
        ?\Closure $claudePost = null,
    ) {
        $this->router = new Router();
        $clock ??= static fn (): \DateTimeImmutable => new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $this->sharedPdo = fn (): \PDO => $this->pdo ??= ($pdoFactory)();
        $auth = $this->auth = new AccountController($config, $this->sharedPdo, $clock);
        $this->router->add('GET', '/me', fn (Request $r, array $p): Response => $auth->me($r));
        $this->router->add('POST', '/account', fn (Request $r, array $p): Response => $auth->start($r));
        $this->router->add('DELETE', '/account', fn (Request $r, array $p): Response => $auth->delete($r));
        $this->router->add('POST', '/account/key', fn (Request $r, array $p): Response => $auth->issueKey($r));
        $this->router->add('POST', '/account/restore', fn (Request $r, array $p): Response => $auth->restore($r));

        // コントローラは、ログインを確かめた後に、初めて要るときに作る（DB につなぐのも、そのとき）
        $placeRepo = self::lazy(fn (): Places => new Places(($this->sharedPdo)(), $clock));
        $diagramRepo = self::lazy(fn (): Diagrams => new Diagrams(($this->sharedPdo)(), $clock, $placeRepo()));
        $diagramItemRepo = self::lazy(fn (): DiagramItems => new DiagramItems(($this->sharedPdo)(), $placeRepo(), $diagramRepo()));
        $diagramLineRepo = self::lazy(fn (): DiagramLines => new DiagramLines(($this->sharedPdo)(), $placeRepo(), $diagramRepo()));
        $itemRepo = self::lazy(fn (): Items => new Items(($this->sharedPdo)(), $clock, $placeRepo(), $diagramItemRepo()));
        $roomRepo = self::lazy(fn (): Rooms => new Rooms(($this->sharedPdo)(), $clock, $placeRepo()));
        $furnitureRepo = self::lazy(fn (): Furniture => new Furniture(($this->sharedPdo)(), $clock, $placeRepo(), $roomRepo()));
        $connectionRepo = self::lazy(fn (): Connections => new Connections(($this->sharedPdo)(), $clock, $placeRepo(), $itemRepo(), $diagramItemRepo()));
        $repo = self::lazy(fn (): Definitions => new Definitions(($this->sharedPdo)(), $clock, $connectionRepo(), $itemRepo()));
        $claudePost ??= ClaudeClient::curlPost();
        $definitions = self::lazy(fn (): DefinitionController => new DefinitionController($repo(), $auth));
        $imports = self::lazy(fn (): ImportController => new ImportController($repo(), $auth, $definitions(), $connectionRepo()));

        // 運用の API。migrate は、テーブルの変更と、汎用の定義を合わせる処理を、同じ接続で行う
        $ops = new OpsController(
            $config,
            $this->sharedPdo,
            $privateDir,
            $httpGet ?? HttpGet::create(),
            $serverTimezone ?? ['default' => date_default_timezone_get(), 'ini' => (string) ini_get('date.timezone')],
            fn (): array => (new GenericCatalog(($this->sharedPdo)(), $repo(), $genericEntries))->sync(),
        );
        $this->router->add('POST', '/_ops/migrate', fn (Request $r, array $p): Response => $ops->migrate($r));
        $this->router->add('GET', '/_ops/probe', fn (Request $r, array $p): Response => $ops->probe($r));
        $this->router->add('POST', '/_ops/echo', fn (Request $r, array $p): Response => $ops->echo($r));
        $this->router->add('GET', '/health', fn (Request $r, array $p): Response => $this->health());

        $this->router->add('GET', '/definitions', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->list($r)));
        $this->router->add('POST', '/definitions', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->create($r)));
        // 入力の文から、Claude が定義の下書きを作る（区切り 12）。/definitions/{id} より先に置く
        $drafts = self::lazy(fn (): DraftController => new DraftController(
            $auth,
            $config,
            self::lazy(fn (): DraftCalls => new DraftCalls(($this->sharedPdo)(), $clock)),
            $claudePost,
        ));
        $this->router->add('POST', '/definitions/draft', $this->authed($drafts, fn (DraftController $c, Request $r, array $p): Response => $c->draft($r)));
        $this->router->add('GET', '/definitions/{id}', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->show($r, $p['id'])));
        $this->router->add('PUT', '/definitions/{id}', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/definitions/{id}', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('POST', '/definitions/{id}/publish', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->publish($r, $p['id'])));
        $this->router->add('DELETE', '/definitions/{id}/publish', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->unpublish($r, $p['id'])));
        $this->router->add('GET', '/catalog', $this->authed($definitions, fn (DefinitionController $c, Request $r, array $p): Response => $c->catalog($r)));
        $this->router->add('POST', '/definitions/{id}/copy', $this->authed($imports, fn (ImportController $c, Request $r, array $p): Response => $c->copy($r, $p['id'])));
        $this->router->add('GET', '/definitions/{id}/diff', $this->authed($imports, fn (ImportController $c, Request $r, array $p): Response => $c->diff($r, $p['id'])));
        $this->router->add('POST', '/definitions/{id}/merge', $this->authed($imports, fn (ImportController $c, Request $r, array $p): Response => $c->merge($r, $p['id'])));

        // 管理の API。管理者でなければ 404 なので、authed（401）を通さない。管理者の確かめは ReviewController の中
        $review = new ReviewController(
            $auth,
            $config,
            self::lazy(fn (): Reviews => new Reviews(($this->sharedPdo)(), $clock, $repo())),
            $repo,
            $claudePost,
        );
        $this->router->add('GET', '/review/definitions', fn (Request $r, array $p): Response => $review->list($r));
        $this->router->add('POST', '/review/definitions/{id}/decide', fn (Request $r, array $p): Response => $review->decide($r, $p['id']));
        $this->router->add('POST', '/review/definitions/{id}/ask', fn (Request $r, array $p): Response => $review->ask($r, $p['id']));
        // ほかのメソッドも、管理者でなければ 404（Router の 405 で、経路があることを教えない）
        foreach (['/review/definitions' => 'GET', '/review/definitions/{id}/decide' => 'POST', '/review/definitions/{id}/ask' => 'POST'] as $path => $allowed) {
            foreach (['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as $method) {
                if ($method !== $allowed) {
                    $this->router->add($method, $path, fn (Request $r, array $p): Response => $review->methodNotAllowed($r));
                }
            }
        }

        $places = self::lazy(fn (): PlaceController => new PlaceController($placeRepo(), $auth));
        $placementRepo = self::lazy(fn (): Placement => new Placement(($this->sharedPdo)(), $placeRepo(), $itemRepo(), $roomRepo()));
        $graphRepo = self::lazy(fn (): Graph => new Graph(($this->sharedPdo)(), $placeRepo(), $itemRepo(), $connectionRepo(), $roomRepo(), $furnitureRepo(), $diagramRepo(), $diagramLineRepo()));
        $items = self::lazy(fn (): ItemController => new ItemController(
            $itemRepo(),
            $placeRepo(),
            $repo(),
            $graphRepo(),
            $auth,
            $placementRepo(),
        ));
        $connections = self::lazy(fn (): ConnectionController => new ConnectionController($connectionRepo(), $itemRepo(), $placeRepo(), $repo(), $auth, new AutoCable(($this->sharedPdo)(), $repo())));
        $rooms = self::lazy(fn (): RoomController => new RoomController($roomRepo(), $placeRepo(), $auth));
        $diagrams = self::lazy(fn (): DiagramController => new DiagramController($diagramRepo(), $placeRepo(), $auth));
        $diagramItems = self::lazy(fn (): DiagramItemController => new DiagramItemController($diagramItemRepo(), $diagramRepo(), $placeRepo(), $auth));
        $diagramLines = self::lazy(fn (): DiagramLineController => new DiagramLineController($diagramLineRepo(), $diagramRepo(), $placeRepo(), $auth));
        $furniture = self::lazy(fn (): FurnitureController => new FurnitureController($furnitureRepo(), $roomRepo(), $placeRepo(), $auth));
        $placement = self::lazy(fn (): PlacementController => new PlacementController(
            $placementRepo(),
            $itemRepo(),
            $roomRepo(),
            $placeRepo(),
            $auth,
        ));
        $this->router->add('GET', '/places', $this->authed($places, fn (PlaceController $c, Request $r, array $p): Response => $c->list($r)));
        $this->router->add('POST', '/places', $this->authed($places, fn (PlaceController $c, Request $r, array $p): Response => $c->create($r)));
        $this->router->add('PUT', '/places/{id}', $this->authed($places, fn (PlaceController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/places/{id}', $this->authed($places, fn (PlaceController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        // 公開リンク（区切り 13）。作る・無効にするは鍵が要る。読むほうは鍵なし（authed を通さない。Cookie を見ない）
        $share = new ShareController($placeRepo, $graphRepo, $auth);
        $this->router->add('PUT', '/places/{id}/share', $this->authed(static fn (): ShareController => $share, fn (ShareController $c, Request $r, array $p): Response => $c->share($r, $p['id'])));
        $this->router->add('DELETE', '/places/{id}/share', $this->authed(static fn (): ShareController => $share, fn (ShareController $c, Request $r, array $p): Response => $c->unshare($r, $p['id'])));
        $this->router->add('GET', '/shared/{token}', fn (Request $r, array $p): Response => $share->show($p['token']));
        $this->router->add('GET', '/places/{id}/graph', $this->authed($items, fn (ItemController $c, Request $r, array $p): Response => $c->graph($r, $p['id'])));
        $this->router->add('POST', '/places/{id}/items', $this->authed($items, fn (ItemController $c, Request $r, array $p): Response => $c->create($r, $p['id'])));
        $this->router->add('PUT', '/items/{id}', $this->authed($items, fn (ItemController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/items/{id}', $this->authed($items, fn (ItemController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('POST', '/places/{id}/connections', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->create($r, $p['id'])));
        $this->router->add('DELETE', '/connections/{id}', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('POST', '/items/{id}/swap', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->swap($r, $p['id'])));
        $this->router->add('POST', '/items/{id}/bypass', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->bypass($r, $p['id'])));
        $this->router->add('POST', '/connections/{id}/via', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->insertCable($r, $p['id'])));
        $this->router->add('POST', '/connections/{id}/move', $this->authed($connections, fn (ConnectionController $c, Request $r, array $p): Response => $c->move($r, $p['id'])));
        $this->router->add('POST', '/places/{id}/diagrams', $this->authed($diagrams, fn (DiagramController $c, Request $r, array $p): Response => $c->create($r, $p['id'])));
        $this->router->add('PUT', '/diagrams/{id}', $this->authed($diagrams, fn (DiagramController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/diagrams/{id}', $this->authed($diagrams, fn (DiagramController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('POST', '/diagrams/{id}/items', $this->authed($diagramItems, fn (DiagramItemController $c, Request $r, array $p): Response => $c->add($r, $p['id'])));
        $this->router->add('DELETE', '/diagrams/{id}/items/{itemId}', $this->authed($diagramItems, fn (DiagramItemController $c, Request $r, array $p): Response => $c->remove($r, $p['id'], $p['itemId'])));
        $this->router->add('PUT', '/diagrams/{id}/layout', $this->authed($diagramItems, fn (DiagramItemController $c, Request $r, array $p): Response => $c->layout($r, $p['id'])));
        $this->router->add('PUT', '/diagrams/{id}/lines', $this->authed($diagramLines, fn (DiagramLineController $c, Request $r, array $p): Response => $c->save($r, $p['id'])));
        $this->router->add('POST', '/places/{id}/rooms', $this->authed($rooms, fn (RoomController $c, Request $r, array $p): Response => $c->create($r, $p['id'])));
        $this->router->add('PUT', '/rooms/{id}', $this->authed($rooms, fn (RoomController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/rooms/{id}', $this->authed($rooms, fn (RoomController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('POST', '/rooms/{id}/furniture', $this->authed($furniture, fn (FurnitureController $c, Request $r, array $p): Response => $c->create($r, $p['id'])));
        $this->router->add('PUT', '/furniture/{id}', $this->authed($furniture, fn (FurnitureController $c, Request $r, array $p): Response => $c->update($r, $p['id'])));
        $this->router->add('DELETE', '/furniture/{id}', $this->authed($furniture, fn (FurnitureController $c, Request $r, array $p): Response => $c->delete($r, $p['id'])));
        $this->router->add('PUT', '/items/{id}/placement', $this->authed($placement, fn (PlacementController $c, Request $r, array $p): Response => $c->place($r, $p['id'])));
        $this->router->add('PUT', '/rooms/{id}/layout', $this->authed($placement, fn (PlacementController $c, Request $r, array $p): Response => $c->layout($r, $p['id'])));
    }

    /**
     * ログインを確かめてから、コントローラを作って呼ぶ経路。
     * ログインしていなければ、コントローラを作らず、DB につながずに 401 を返す
     * （Cookie が無いときは、requireUser は DB に触れない）
     *
     * @template C of object
     * @param \Closure(): C $controller self::lazy で作ったもの
     * @param \Closure(C, Request, array<string,string>): Response $call
     * @return \Closure(Request, array<string,string>): Response
     */
    private function authed(\Closure $controller, \Closure $call): \Closure
    {
        $auth = $this->auth;
        return static function (Request $r, array $p) use ($auth, $controller, $call): Response {
            $auth->requireUser($r);
            return $call($controller(), $r, $p);
        };
    }

    /**
     * 初めて呼ばれたときに作り、2 回目からは同じものを返す（1 回のリクエストの中で使い回す）
     *
     * @template T of object
     * @param \Closure(): T $make
     * @return \Closure(): T
     */
    private static function lazy(\Closure $make): \Closure
    {
        $made = null;
        return static function () use (&$made, $make): object {
            return $made ??= $make();
        };
    }

    /** 後の API が requireUser / currentUser を使うための、1 つだけの AccountController */
    public function auth(): AccountController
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
            // 鍵の期限を延ばしたときは、同じ鍵の Cookie を付け直す
            return $this->auth->withRenewedCookie($request, $this->router->dispatch($request));
        } catch (HttpError $e) {
            // 鍵を確かめた後の誤り（404 など）でも、延ばした期限を Cookie に映す
            return $this->auth->withRenewedCookie($request, self::errorResponse($e));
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
