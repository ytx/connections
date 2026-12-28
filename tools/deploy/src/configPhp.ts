export type ReviewSettings = { apiKey: string; model: string; dailyMax: number };
// Claude に定義の下書きを作ってもらう回数の上限（1 人と全体の、1 日）。どちらかが 0 なら、使わない。キーとモデルは review を使う
export type DraftSettings = { userDailyMax: number; dailyMax: number };

// 任意の設定（.env.<環境> → config.php）。書かなければ、サーバの既定と同じ値になる
export type OptionalSettings = {
  accountsOpen: boolean;
  accountsMax: number;
  adminUsers: string;   // カンマ区切りの public_id。'' は管理者なし
  review: ReviewSettings;   // apiKey が '' なら、Claude を使わない
  draft: DraftSettings;
};

export type ConfigValues = {
  env: 'staging' | 'production';
  appUrl: string;
  release: string;
  deployToken: string;
  db: { host: string; port: number; name: string; user: string; password: string };
} & OptionalSettings;

export const DEFAULT_ACCOUNTS_MAX = 1000;
export const DEFAULT_REVIEW_MODEL = 'claude-haiku-5-5';
export const DEFAULT_REVIEW_DAILY_MAX = 200;
export const DEFAULT_DRAFT_USER_DAILY_MAX = 10;
export const DEFAULT_DRAFT_DAILY_MAX = 200;

const PUBLIC_ID_PATTERN = /^[0-9a-z]{12}$/;
const MODEL_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const DIGITS = /^\d{1,9}$/;

// 値はメッセージに入れない（キーの名前だけ）
function checkNat(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new Error(`${name} は 0 以上の整数にする`);
}

function checkAdminUsers(list: string): void {
  if (list === '') return;
  for (const id of list.split(',')) {
    if (!PUBLIC_ID_PATTERN.test(id)) throw new Error('ADMIN_USERS の形が正しくない（12 文字の小文字の英数字を、カンマで区切る）');
  }
}

function checkReview(r: ReviewSettings): void {
  if (/[\s\x00-\x1f\x7f]/.test(r.apiKey)) throw new Error('REVIEW_API_KEY に空白や制御文字は使えない');
  if (!MODEL_PATTERN.test(r.model)) throw new Error('REVIEW_MODEL の形が正しくない');
  checkNat('REVIEW_DAILY_MAX', r.dailyMax);
}

function checkDraft(d: DraftSettings): void {
  checkNat('DRAFT_USER_DAILY_MAX', d.userDailyMax);
  checkNat('DRAFT_DAILY_MAX', d.dailyMax);
}

// 環境変数から、任意の設定を読む。空の値は、書かなかったのと同じ（既定）。
// 古いキー（GOOGLE_CLIENT_ID、ALLOWED_EMAILS）は、読まない（書いてあっても誤りにしない）
export function settingsFromEnv(env: Record<string, string | undefined>): OptionalSettings {
  const get = (k: string): string => (env[k] ?? '').trim();
  const nat = (k: string, dflt: number): number => {
    const v = get(k);
    if (v === '') return dflt;
    if (!DIGITS.test(v)) throw new Error(`${k} は 0 以上の整数にする`);
    return Number(v);
  };
  const open = get('ACCOUNTS_OPEN');
  if (open !== '' && open !== 'true' && open !== 'false') throw new Error('ACCOUNTS_OPEN は true か false にする');
  const admin = get('ADMIN_USERS').split(',').map((x) => x.trim()).filter((x) => x !== '').join(',');
  if (admin !== '' && !admin.split(',').every((id) => PUBLIC_ID_PATTERN.test(id))) {
    throw new Error('ADMIN_USERS の形が正しくない（12 文字の小文字の英数字を、カンマで区切る）');
  }
  const review: ReviewSettings = {
    apiKey: get('REVIEW_API_KEY'),
    model: get('REVIEW_MODEL') || DEFAULT_REVIEW_MODEL,
    dailyMax: nat('REVIEW_DAILY_MAX', DEFAULT_REVIEW_DAILY_MAX),
  };
  checkReview(review);
  const draft: DraftSettings = {
    userDailyMax: nat('DRAFT_USER_DAILY_MAX', DEFAULT_DRAFT_USER_DAILY_MAX),
    dailyMax: nat('DRAFT_DAILY_MAX', DEFAULT_DRAFT_DAILY_MAX),
  };
  checkDraft(draft);
  return { accountsOpen: open !== 'false', accountsMax: nat('ACCOUNTS_MAX', DEFAULT_ACCOUNTS_MAX), adminUsers: admin, review, draft };
}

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
  checkNat('ACCOUNTS_MAX', v.accountsMax);
  checkAdminUsers(v.adminUsers);
  checkReview(v.review);
  checkDraft(v.draft);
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
    'accounts' => [
        'open' => ${v.accountsOpen ? 'true' : 'false'},
        'max' => ${v.accountsMax},
    ],
    'admin' => [
        'users' => ${q(v.adminUsers)},
    ],
    'review' => [
        'api_key' => ${q(v.review.apiKey)},
        'model' => ${q(v.review.model)},
        'daily_max' => ${v.review.dailyMax},
    ],
    'draft' => [
        'user_daily_max' => ${v.draft.userDailyMax},
        'daily_max' => ${v.draft.dailyMax},
    ],
];
`;
}
