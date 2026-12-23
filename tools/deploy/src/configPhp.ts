export type ConfigValues = {
  env: 'staging' | 'production';
  appUrl: string;
  release: string;
  deployToken: string;
  db: { host: string; port: number; name: string; user: string; password: string };
  googleClientId: string;
  allowedEmails: string;   // カンマ区切り。'' はだれでも
};

export const GOOGLE_CLIENT_ID_PATTERN = /^[0-9a-z-]+\.apps\.googleusercontent\.com$/;

// PHP の単一引用符の文字列。\ と ' だけを逃がせばよい（$ や改行はそのまま入る）
function q(s: string): string {
  if (s.includes('\0')) throw new Error('設定の値に NUL は使えない');
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function renderConfigPhp(v: ConfigValues): string {
  if (v.deployToken.length < 32) throw new Error('DEPLOY_TOKEN は 32 文字以上にする');
  // 1 種類の文字だけ（例の 0 ばかり）や、文字の種類が少ない値は、推測できるので使わない（値は出さない）
  if (new Set(v.deployToken).size < 8) throw new Error('DEPLOY_TOKEN の文字の種類が少ない。openssl rand -hex 32 で作る');
  if (!Number.isInteger(v.db.port) || v.db.port < 1 || v.db.port > 65535) {
    throw new Error('DB_PORT は 1〜65535 の整数にする');
  }
  // 値はメッセージに入れない
  if (!GOOGLE_CLIENT_ID_PATTERN.test(v.googleClientId)) throw new Error('GOOGLE_CLIENT_ID の形が正しくない');
  return `<?php
// deploy の道具が生成した設定。手で編集しない
return [
    'env' => ${q(v.env)},
    'app_url' => ${q(v.appUrl)},
    'release' => ${q(v.release)},
    'deploy_token' => ${q(v.deployToken)},
    'db' => [
        'host' => ${q(v.db.host)},
        'port' => ${v.db.port},
        'name' => ${q(v.db.name)},
        'user' => ${q(v.db.user)},
        'password' => ${q(v.db.password)},
    ],
    'google' => [
        'client_id' => ${q(v.googleClientId)},
    ],
    'auth' => [
        'allowed_emails' => ${q(v.allowedEmails)},
    ],
];
`;
}
