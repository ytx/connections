<?php
declare(strict_types=1);

namespace App\Ops;

use App\Config;
use App\MigrationError;
use App\MigrationRecordError;
use App\Migrator;
use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;

final class OpsController
{
    /** 外への HTTPS の確かめ先（Claude の API の入口）。GET で、つながることだけを見る。API キーは送らない */
    private const OUTBOUND_URL = 'https://api.anthropic.com/';

    /** @param \Closure():\PDO $pdoFactory */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $pdoFactory,
        private readonly string $privateDir,
        /** @var \Closure(string,int):int 状態コードを返す。失敗は例外 */
        private readonly \Closure $httpGet,
        /** @var array{default:string,ini:string} アプリが変える前の、ホストのタイムゾーン */
        private readonly array $serverTimezone,
        /** @var \Closure(): array{created:int, updated:int, hidden:int} 汎用の定義を一覧に合わせる（GenericCatalog::sync） */
        private readonly \Closure $genericSync,
    ) {
    }

    public function migrate(Request $request): Response
    {
        $this->authorize($request);
        $migrator = new Migrator(($this->pdoFactory)(), $this->privateDir . '/migrations');
        $generic = null;
        try {
            // テーブルの変更の後に、毎回、汎用の定義を合わせる。同じロックの中で続けて行い、同時の migrate と重ならない。
            // 失敗しても、流し直せば同じ結果になる
            $applied = $migrator->run(function () use (&$generic): void {
                $generic = $this->syncGeneric();
            });
        } catch (MigrationRecordError $e) {
            throw new HttpError(500, 'MIGRATION_NOT_RECORDED', $e->migrationFile);
        } catch (MigrationError $e) {
            throw new HttpError(500, 'MIGRATION_FAILED', $e->migrationFile !== '' ? $e->migrationFile : $e->getMessage());
        }
        $version = $migrator->currentVersion();
        return Response::json(['applied' => $applied, 'version' => $version, 'generic' => $generic]);
    }

    /** @return array{created:int, updated:int, hidden:int} */
    private function syncGeneric(): array
    {
        try {
            return ($this->genericSync)();
        } catch (\Throwable $e) {
            // 汎用の定義の内容は利用者の情報ではないが、例外の種類と文だけを残す（スタックトレースは残さない）
            error_log(preg_replace('/[\r\n]+/', ' ', sprintf('generic sync failed: %s: %s', $e::class, $e->getMessage())) ?? 'generic sync failed');
            throw new HttpError(500, 'GENERIC_SYNC_FAILED', '汎用の定義を合わせられませんでした');
        }
    }

    /** 共用サーバの実際の設定を、外から調べる。設定の値や、サーバ上のパスは返さない */
    public function probe(Request $request): Response
    {
        $this->authorize($request);
        $extensions = [];
        foreach (['curl', 'openssl', 'pdo_mysql', 'mbstring', 'sodium', 'json'] as $name) {
            $extensions[$name] = extension_loaded($name);
        }
        $db = $this->dbInfo();
        return Response::json([
            'php_version' => PHP_VERSION,
            'sapi' => php_sapi_name(),
            'max_execution_time' => (int) ini_get('max_execution_time'),
            'memory_limit' => (string) ini_get('memory_limit'),
            'upload_max_filesize' => (string) ini_get('upload_max_filesize'),
            'post_max_size' => (string) ini_get('post_max_size'),
            'timezone' => date_default_timezone_get(),
            'server_timezone' => $this->serverTimezone,
            'display_errors' => (string) ini_get('display_errors'),
            'display_startup_errors' => (string) ini_get('display_startup_errors'),
            'log_errors' => filter_var(ini_get('log_errors'), FILTER_VALIDATE_BOOLEAN),
            'error_log_set' => (string) ini_get('error_log') !== '',
            'opcache_enabled' => $this->opcacheEnabled(),
            'opcache_revalidate_freq' => extension_loaded('Zend OPcache') ? (int) ini_get('opcache.revalidate_freq') : null,
            'config_mode' => $this->configMode(),
            'config_owner_matches' => $this->configOwnerMatches(),
            'extensions' => $extensions,
            'authorization_header_received' => $request->header('Authorization') !== null,
            'outbound_https' => $this->outbound(),
            'mysql_version' => $db['mysql_version'],
            'transaction_isolation' => $db['transaction_isolation'],
            // アプリは encode の間だけ変える（Response::encode）ので、ここではホストの設定のまま
            'serialize_precision' => (string) ini_get('serialize_precision'),
            'private_var_writable' => $this->varWritable(),
        ]);
    }

    /** 本文を解釈せず、長さと sha256 だけを返す。WAF が本文で遮るかを調べるため */
    public function echo(Request $request): Response
    {
        $this->authorize($request);
        return Response::json([
            'received_bytes' => strlen($request->body),
            'sha256' => hash('sha256', $request->body),
        ]);
    }

    private function authorize(Request $request): void
    {
        $expected = (string) $this->config->get('deploy_token');
        $given = $request->header('X-Deploy-Token');
        if ($expected === '' || $given === null || !hash_equals($expected, $given)) {
            throw new HttpError(403, 'FORBIDDEN', '許可されていません');
        }
    }

    /**
     * 外への HTTPS で、確かめ先につながるか。キーを送らないので、入口の状態コードは 2xx とは限らない。
     * TLS をつないで、HTTP の応答（状態コード）が返れば ok
     *
     * @return array{ok:bool,status?:int,error?:string}
     */
    private function outbound(): array
    {
        try {
            $status = ($this->httpGet)(self::OUTBOUND_URL, 5);
        } catch (\Throwable $e) {
            return ['ok' => false, 'error' => mb_substr($e->getMessage(), 0, 200)];
        }
        return $status >= 100 && $status <= 599
            ? ['ok' => true, 'status' => $status]
            : ['ok' => false, 'error' => "HTTP $status"];
    }

    /**
     * DB の版と分離レベル（例 REPEATABLE-READ）。1 回だけつなぐ。つながらなければ、どちらも null
     *
     * @return array{mysql_version:?string, transaction_isolation:?string}
     */
    private function dbInfo(): array
    {
        try {
            $pdo = ($this->pdoFactory)();
        } catch (\Throwable) {
            return ['mysql_version' => null, 'transaction_isolation' => null];
        }
        return [
            'mysql_version' => self::scalar($pdo, 'SELECT VERSION()'),
            'transaction_isolation' => self::scalar($pdo, 'SELECT @@transaction_isolation'),
        ];
    }

    private static function scalar(\PDO $pdo, string $sql): ?string
    {
        try {
            $value = $pdo->query($sql)->fetchColumn();
            return is_string($value) ? $value : null;
        } catch (\Throwable) {
            return null;
        }
    }

    private function opcacheEnabled(): bool
    {
        return extension_loaded('Zend OPcache') && filter_var(ini_get('opcache.enable'), FILTER_VALIDATE_BOOLEAN);
    }

    /** 設定ファイルの権限（8 進数の文字列。例 "600"）。分からなければ null */
    private function configMode(): ?string
    {
        $perms = @fileperms($this->privateDir . '/config.php');
        return $perms === false ? null : sprintf('%o', $perms & 0777);
    }

    /** PHP を動かしているユーザーが、設定ファイルの持ち主か。分からなければ null */
    private function configOwnerMatches(): ?bool
    {
        $owner = @fileowner($this->privateDir . '/config.php');
        // PHP を動かしているユーザー。posix が無ければ、スクリプトの持ち主（getmyuid）で代える
        $me = function_exists('posix_geteuid') ? posix_geteuid() : getmyuid();
        return $owner === false || $me === false ? null : $me === $owner;
    }

    private function varWritable(): bool
    {
        $dir = $this->privateDir . '/var';
        if (!is_dir($dir)) {
            return false;
        }
        $file = $dir . '/.probe-' . bin2hex(random_bytes(6));
        if (@file_put_contents($file, 'probe') === false) {
            return false;
        }
        @unlink($file);
        return true;
    }
}
