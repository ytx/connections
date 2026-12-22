<?php
declare(strict_types=1);

ini_set('display_errors', '0');
date_default_timezone_set('Asia/Tokyo');

$private = dirname(__DIR__) . '/_private';
require $private . '/vendor/autoload.php';

$config = App\Config::load($private . '/config.php');

// DB のコードは次の Task で App\Db::connect に置き換える
$pdoFactory = static fn (): PDO => new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $config->get('db.host'), $config->get('db.port'), $config->get('db.name')),
    (string) $config->get('db.user'),
    (string) $config->get('db.password'),
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
);

$kernel = new App\Kernel($config, $pdoFactory);
$kernel->handle(App\Http\Request::fromGlobals())->send();
