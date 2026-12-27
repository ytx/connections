<?php
// 手元の開発用の設定
return [
    'env' => 'development',
    'app_url' => 'http://localhost:23408',
    'release' => 'dev',
    'deploy_token' => 'dev-token',
    // 管理者の利用者の番号（public_id）。カンマ区切り。空なら、管理者なし
    'admin' => ['users' => ''],
    // 新しく始められるか（false なら「復元する」だけ）と、利用者の数の上限（汎用の定義の持ち主を除く）
    'accounts' => ['open' => true, 'max' => 1000],
    'db' => [
        'host' => 'db',
        'port' => 3306,
        'name' => 'connections',
        'user' => 'connections',
        'password' => 'connections',
    ],
];
