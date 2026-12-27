<?php
// 手元の開発用の設定
return [
    'env' => 'development',
    'app_url' => 'http://localhost:23408',
    'release' => 'dev',
    'deploy_token' => 'dev-token',
    // 管理者の利用者の番号（public_id）。カンマ区切り。空なら、管理者なし
    'admin' => ['users' => ''],
    'db' => [
        'host' => 'db',
        'port' => 3306,
        'name' => 'connections',
        'user' => 'connections',
        'password' => 'connections',
    ],
];
