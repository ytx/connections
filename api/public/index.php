<?php
declare(strict_types=1);

// エラーは画面に出さず、公開されない場所のログへ（php.ini や .htaccess に頼らず、コードで決める）
ini_set('log_errors', '1');
ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('html_errors', '0');
// 例外のスタックトレースに、関数の引数（DB のパスワードなど）を入れない
ini_set('zend.exception_ignore_args', '1');
header_remove('X-Powered-By');
// ホストの既定のタイムゾーンは、アプリが自分の設定に変える前に控える（probe で返す）
$serverTimezone = ['default' => date_default_timezone_get(), 'ini' => (string) ini_get('date.timezone')];
date_default_timezone_set('Asia/Tokyo');

$private = dirname(__DIR__) . '/_private';
require $private . '/vendor/autoload.php';

// 設定が読めなくても、今までと同じ失敗のしかた（例外）にする。読めたときだけ error_log を決める
$configError = null;
try {
    $config = App\Config::load($private . '/config.php');
    $logPath = App\ErrorLog::path($private, (string) $config->get('deploy_token'));
    if ($logPath !== null) {
        ini_set('error_log', $logPath);
    }
} catch (Throwable $e) {
    $configError = $e;
}
if ($configError !== null) {
    throw $configError;
}

$pdoFactory = static fn (): PDO => App\Db::connect($config);

// 時刻は UTC（DB に入れる日時と、トークンの期限の比べ方をそろえる）
$clock = static fn (): DateTimeImmutable => new DateTimeImmutable('now', new DateTimeZone('UTC'));
$kernel = new App\Kernel($config, $pdoFactory, $private, null, $serverTimezone, App\Net\HttpFetch::create(), $clock);
$kernel->handle(App\Http\Request::fromGlobals())->send();
