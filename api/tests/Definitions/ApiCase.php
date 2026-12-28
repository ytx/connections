<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Config;
use App\Definitions\Definitions;
use App\Http\Request;
use App\Http\Response;
use App\Kernel;
use App\Places\Connections;
use App\Places\Items;
use App\Places\Places;
use PHPUnit\Framework\TestCase;
use Tests\Auth\AuthDb;
use Tests\Auth\FakeClock;
use Tests\PrivateDir;
use Tests\TestDb;
use Tests\TestHost;

/** 定義の API の通しのテストの土台。DB を作り直し、Kernel を作る */
abstract class ApiCase extends TestCase
{
    protected const COOKIE = '__Host-cx_session'; // TestHost::APP_URL は https

    protected \PDO $pdo;
    protected FakeClock $clock;
    protected Kernel $kernel;
    private string $dir;
    private ?string $oldErrorLog = null;
    /** 本体が書くログ（error_log）のファイル */
    protected string $logPath = '';

    protected function setUp(): void
    {
        $this->pdo = AuthDb::fresh();
        $this->clock = new FakeClock('2026-01-01 00:00:00 UTC');
        $this->dir = PrivateDir::create();
        // PHPUnit は test の前に error_log を差し替えるので、本体の中（call）でも向け直す（ログを画面に出さない）
        $this->logPath = $this->dir . '/php.log';
        $prev = ini_set('error_log', $this->logPath);
        $this->oldErrorLog = $prev === false ? '' : $prev;
        $this->kernel = $this->makeKernel();
    }

    /**
     * テストの Kernel。設定の上書き（深いところは置き換え）、Claude を呼ぶ関数、本体の接続を作る関数を、差し替えられる
     *
     * @param array<string,mixed> $over
     * @param ?\Closure(string, array<string,string>, string, int): array{status:int, body:string} $claudePost
     * @param ?\Closure(): \PDO $connect null なら TestDb::connect
     */
    protected function makeKernel(array $over = [], ?\Closure $claudePost = null, ?\Closure $connect = null): Kernel
    {
        return new Kernel(
            new Config(array_replace_recursive(TestDb::values(), $over)),
            $connect ?? fn (): \PDO => TestDb::connect(),
            $this->dir,
            fn (string $u, int $t): int => 200,
            ['default' => 'UTC', 'ini' => ''],
            $this->clock->closure(),
            claudePost: $claudePost,
        );
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
        // PHPUnit はテストの物を最後まで持つので、DB の接続をここで閉じる（接続の数の上限に当たらないように）。
        // Kernel は自分を指すクロージャを持つので、循環を回収する
        unset($this->kernel, $this->pdo);
        gc_collect_cycles();
    }

    /** テストの接続の Definitions（Kernel と同じ組み立て） */
    protected function definitionsRepo(): Definitions
    {
        $clock = $this->clock->closure();
        $places = new Places($this->pdo, $clock);
        $items = new Items($this->pdo, $clock, $places);
        return new Definitions($this->pdo, $clock, new Connections($this->pdo, $clock, $places, $items), $items);
    }

    /** @var array<string, array{id:int, public_id:string, cookies:array<string,string>}> 名前ごとに覚えた利用者 */
    private array $logins = [];

    /**
     * 名前（任意の文字）ごとに、利用者を 1 人作って覚える。同じ名前で 2 度呼ぶと、同じ利用者（同じ Cookie）を返す。
     * 作るのは POST /account（「はじめる」）。id は、テストが DB を引くための内部の id（応答には入らないので、public_id から引く）
     *
     * @return array{id:int, public_id:string, cookies:array<string,string>}
     */
    protected function loginAs(string $name): array
    {
        if (isset($this->logins[$name])) {
            return $this->logins[$name];
        }
        $res = $this->call('POST', '/account');
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $publicId = (string) $res->body['user']['public_id'];
        $st = $this->pdo->prepare('SELECT id FROM users WHERE public_id = ?');
        $st->execute([$publicId]);
        $id = (int) $st->fetchColumn();
        $this->assertGreaterThan(0, $id);
        foreach ($res->cookies as $c) {
            if (preg_match('/\A' . preg_quote(self::COOKIE, '/') . '=([^;]+)/', $c, $m) === 1) {
                return $this->logins[$name] = ['id' => $id, 'public_id' => $publicId, 'cookies' => [self::COOKIE => $m[1]]];
            }
        }
        $this->fail('Set-Cookie が無い');
    }

    /**
     * @param array<string,mixed>|null $body
     * @param array<string,string> $cookies
     * @param array<string,mixed> $query
     */
    protected function call(string $method, string $path, ?array $body = null, array $cookies = [], array $query = []): Response
    {
        ini_set('error_log', $this->logPath);
        $headers = ['host' => TestHost::HOST, 'content-type' => 'application/json', 'x-connections-request' => '1'];
        $raw = $body === null ? '' : json_encode($body, JSON_THROW_ON_ERROR);
        return $this->kernel->handle(new Request($method, $path, $query, $headers, $raw, $cookies));
    }

    /** @param array<string,mixed> $over @return array<string,mixed> 登録できる本文 */
    protected function sample(array $over = []): array
    {
        return array_replace([
            'kind' => 'device', 'maker' => 'Anker', 'model' => 'A8381', 'name' => 'USB ハブ',
            'purchase_url' => 'https://example.com/buy', 'manual_url' => null, 'memo' => "机の下\n左側",
            'width_cm' => 12.5, 'depth_cm' => 4, 'height_cm' => null, 'cable_length_cm' => null,
            'ports' => [
                ['label' => '入力', 'shape' => 'usb-c', 'gender' => 'female', 'standard' => 'USB 3.2', 'direction' => 'in'],
                ['label' => '出力 1', 'shape' => 'usb-a', 'gender' => 'female', 'standard' => ''],
            ],
        ], $over);
    }

    protected function assertError(Response $res, int $status, string $code): void
    {
        $this->assertSame($status, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        $this->assertSame($code, $res->body['error']['code'] ?? null);
    }

    protected function rows(string $table): int
    {
        return (int) $this->pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn();
    }

    /** テーブルに定義の行を直接入れる @param array<string,mixed> $over 列の値 */
    protected function insertDefinition(int $ownerId, array $over = []): int
    {
        $cols = array_replace([
            'owner_id' => $ownerId, 'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'Dock', 'memo' => '',
            'created_at' => '2026-01-01 00:00:00', 'updated_at' => '2026-01-01 00:00:00',
        ], $over);
        $sql = sprintf(
            'INSERT INTO definitions (%s) VALUES (%s)',
            implode(', ', array_keys($cols)),
            implode(', ', array_fill(0, count($cols), '?')),
        );
        $this->pdo->prepare($sql)->execute(array_values($cols));
        return (int) $this->pdo->lastInsertId();
    }

    /**
     * 定義を「公開中」にする（承認の仕組みを通さず、DB を直接書く）。ほかの人の定義を探す・見る・取り込むテストの前に使う。
     * 中身を変える保存の後は「確認待ち」に戻るので、続けて見せるときは、もう一度呼ぶ
     */
    protected function publishForTest(int $id): void
    {
        $this->pdo->prepare(
            "UPDATE definitions SET publish_state = 'published', publish_reason = NULL, publish_decided_at = ?, publish_decided_by = 'admin' WHERE id = ?"
        )->execute(['2026-01-01 00:00:00', $id]);
    }

    /** @param array<string,string> $cookies @return array<string,mixed> 登録した定義の Detail */
    protected function create(array $cookies, array $over = []): array
    {
        $res = $this->call('POST', '/definitions', $this->sample($over), $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['definition'];
    }
}
