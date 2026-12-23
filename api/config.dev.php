<?php
// 手元の開発用の設定
return [
    'env' => 'development',
    'app_url' => 'http://localhost:23408',
    'release' => 'dev',
    'deploy_token' => 'dev-token',
    'google' => ['client_id' => ''],
    'auth' => ['allowed_emails' => ''],
    'db' => [
        'host' => 'db',
        'port' => 3306,
        'name' => 'connections',
        'user' => 'connections',
        'password' => 'connections',
    ],
];
