<?php
declare(strict_types=1);

ini_set('display_errors', '0');
// 例外のスタックトレースに、関数の引数（DB のパスワードなど）を入れない
ini_set('zend.exception_ignore_args', '1');
date_default_timezone_set('Asia/Tokyo');

$private = dirname(__DIR__) . '/_private';
require $private . '/vendor/autoload.php';

$config = App\Config::load($private . '/config.php');

$pdoFactory = static fn (): PDO => App\Db::connect($config);

$kernel = new App\Kernel($config, $pdoFactory, $private);
$kernel->handle(App\Http\Request::fromGlobals())->send();
