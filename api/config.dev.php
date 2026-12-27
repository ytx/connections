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
    // create_per_hour・create_per_day は「はじめる」の回数の上限（無ければ 5・20）。手元の e2e は、
    // 同じ 127.0.0.1 から、1 回におよそ 200 人を作るので、大きくする。restore_fails_per_hour は「復元する」の
    // 失敗の上限（無ければ 10）。e2e が古いキーを試すので、大きくする。確認用の環境と本番の設定には、書かない
    'accounts' => [
        'open' => true,
        'max' => 1000,
        'create_per_hour' => 100000,
        'create_per_day' => 100000,
        'restore_fails_per_hour' => 100000,
    ],
    // Claude による定義の確認。api_key が空なら使わない（管理者が手で決める）。手元では空のまま
    'review' => [
        'api_key' => '',
        'model' => 'claude-haiku-5-5',
        'daily_max' => 200,
    ],
    'db' => [
        'host' => 'db',
        'port' => 3306,
        'name' => 'connections',
        'user' => 'connections',
        'password' => 'connections',
    ],
];
