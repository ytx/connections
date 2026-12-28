import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { renderConfigPhp, settingsFromEnv, type ConfigValues } from '../src/configPhp.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const token = '0123456789abcdef'.repeat(2);

function base(password = 'pw'): ConfigValues {
  return {
    env: 'staging', appUrl: 'https://connections.example.com', release: 'r1', deployToken: token,
    db: { host: 'db.example.com', port: 3306, name: 'connections', user: 'u', password },
    accountsOpen: true, accountsMax: 1000, adminUsers: '',
    review: { apiKey: '', model: 'claude-haiku-5-5', dailyMax: 200 },
    draft: { userDailyMax: 10, dailyMax: 200 },
  };
}

// 生成した PHP を、標準入力から本物の PHP に読ませる。PHP_CMD（空白区切り）があればそれを使う
function evalPhp(code: string): unknown {
  const cmd = process.env.PHP_CMD
    ? process.env.PHP_CMD.split(/\s+/).filter(Boolean)
    : ['docker', 'compose', '--env-file', `${root}.env.dev`, 'exec', '-T', 'api', 'php'];
  try {
    const out = execFileSync(cmd[0]!, [...cmd.slice(1), '-r',
      '$c = stream_get_contents(STDIN); $f = tempnam(sys_get_temp_dir(), "cfg"); file_put_contents($f, $c); echo json_encode(require $f); unlink($f);'],
      { input: code, encoding: 'utf8', cwd: root });
    return JSON.parse(out);
  } catch (e) {
    throw new Error('PHP の実行に失敗した。api コンテナが起動していない可能性がある（docker compose up -d）。PHP_CMD でも指定できる: ' + (e as Error).message);
  }
}

test.each(["p'ass", 'p\\ass', 'p$ass', 'p"ass', 'p\nass', "'); system('id'); //", 'パスワード', '<?php'])(
  'パスワード %j がそのまま読める', (pw) => {
    const got = evalPhp(renderConfigPhp(base(pw))) as { db: { password: string } };
    expect(got.db.password).toBe(pw);
  });

test('短い合言葉は拒否する', () => {
  expect(() => renderConfigPhp({ ...base(), deployToken: token.slice(1) })).toThrow();
  expect(() => renderConfigPhp({ ...base(), deployToken: token })).not.toThrow();
  expect(() => renderConfigPhp({ ...base(), deployToken: '0'.repeat(64) })).toThrow();
  expect(() => renderConfigPhp({ ...base(), deployToken: 'abcdefg'.repeat(10) })).toThrow();   // 7 種類
});

test('設定の形が Config の期待どおり。google と auth は書かない', () => {
  const got = evalPhp(renderConfigPhp(base()));
  expect(got).toEqual({
    env: 'staging', app_url: 'https://connections.example.com', release: 'r1', deploy_token: token,
    db: { host: 'db.example.com', port: 3306, name: 'connections', user: 'u', password: 'pw' },
    accounts: { open: true, max: 1000 },
    admin: { users: '' },
    review: { api_key: '', model: 'claude-haiku-5-5', daily_max: 200 },
    draft: { user_daily_max: 10, daily_max: 200 },
  });
  const o = got as { db: { port: unknown }; accounts: { open: unknown; max: unknown }; review: { daily_max: unknown }; draft: { user_daily_max: unknown; daily_max: unknown } };
  expect(typeof o.db.port).toBe('number');
  expect(typeof o.accounts.open).toBe('boolean');
  expect(typeof o.accounts.max).toBe('number');
  expect(typeof o.review.daily_max).toBe('number');
  expect(typeof o.draft.user_daily_max).toBe('number');
  expect(typeof o.draft.daily_max).toBe('number');
});

test('下書きの回数の上限が、元の値と一致する（0 は使わない）', () => {
  const got = evalPhp(renderConfigPhp({ ...base(), draft: { userDailyMax: 0, dailyMax: 35 } })) as { draft: { user_daily_max: number; daily_max: number } };
  expect(got.draft).toEqual({ user_daily_max: 0, daily_max: 35 });
});

test('accounts.open は false も、そのまま真偽値で戻る', () => {
  const got = evalPhp(renderConfigPhp({ ...base(), accountsOpen: false, accountsMax: 5 })) as { accounts: { open: boolean; max: number } };
  expect(got.accounts).toEqual({ open: false, max: 5 });
});

test('管理者の番号と、Claude の設定が、元の値と一致する（引用符も安全）', () => {
  const got = evalPhp(renderConfigPhp({
    ...base(), adminUsers: 'abcdefghij12,0123456789ab',
    review: { apiKey: "k'ey\\x", model: 'claude-opus-5-5', dailyMax: 7 },
  })) as { admin: { users: string }; review: { api_key: string; model: string; daily_max: number } };
  expect(got.admin.users).toBe('abcdefghij12,0123456789ab');
  expect(got.review).toEqual({ api_key: "k'ey\\x", model: 'claude-opus-5-5', daily_max: 7 });
});

test('port が整数でなければ拒否する', () => {
  expect(() => renderConfigPhp({ ...base(), db: { ...base().db, port: 1.5 } })).toThrow();
  expect(() => renderConfigPhp({ ...base(), db: { ...base().db, port: NaN } })).toThrow();
});

test('settingsFromEnv：何も書かなければ既定の値', () => {
  expect(settingsFromEnv({})).toEqual({
    accountsOpen: true, accountsMax: 1000, adminUsers: '',
    review: { apiKey: '', model: 'claude-haiku-5-5', dailyMax: 200 },
    draft: { userDailyMax: 10, dailyMax: 200 },
  });
});

test('settingsFromEnv：書いた値が入る。管理者は前後の空白と空の要素を除く', () => {
  expect(settingsFromEnv({
    ACCOUNTS_OPEN: 'false', ACCOUNTS_MAX: '50', ADMIN_USERS: ' abcdefghij12 , 0123456789ab,',
    REVIEW_API_KEY: 'sk-test-value', REVIEW_MODEL: 'claude-sonnet-5-5', REVIEW_DAILY_MAX: '0',
    DRAFT_USER_DAILY_MAX: '3', DRAFT_DAILY_MAX: '0',
  })).toEqual({
    accountsOpen: false, accountsMax: 50, adminUsers: 'abcdefghij12,0123456789ab',
    review: { apiKey: 'sk-test-value', model: 'claude-sonnet-5-5', dailyMax: 0 },
    draft: { userDailyMax: 3, dailyMax: 0 },
  });
});

test('settingsFromEnv：空の値は、書かなかったのと同じ（既定）', () => {
  const s = settingsFromEnv({ ACCOUNTS_OPEN: '', ACCOUNTS_MAX: '', REVIEW_MODEL: '', REVIEW_DAILY_MAX: '', DRAFT_USER_DAILY_MAX: ' ', DRAFT_DAILY_MAX: '' });
  expect(s.accountsOpen).toBe(true);
  expect(s.accountsMax).toBe(1000);
  expect(s.review.model).toBe('claude-haiku-5-5');
  expect(s.review.dailyMax).toBe(200);
  expect(s.draft).toEqual({ userDailyMax: 10, dailyMax: 200 });
});

test('settingsFromEnv：古いキー（GOOGLE_CLIENT_ID、ALLOWED_EMAILS）があっても誤りにしない', () => {
  expect(() => settingsFromEnv({ GOOGLE_CLIENT_ID: 'x.apps.googleusercontent.com', ALLOWED_EMAILS: 'user@example.com' })).not.toThrow();
});

test.each([
  ['ACCOUNTS_OPEN', 'yes'], ['ACCOUNTS_OPEN', 'TRUE'], ['ACCOUNTS_MAX', '-1'], ['ACCOUNTS_MAX', '1.5'], ['ACCOUNTS_MAX', 'abc'],
  ['ADMIN_USERS', 'short'], ['ADMIN_USERS', 'ABCDEFGHIJ12'], ['ADMIN_USERS', 'abcdefghij12;abcdefghij13'], ['ADMIN_USERS', 'abcdefghij12,bad!'],
  ['REVIEW_MODEL', "x'; phpinfo(); //"], ['REVIEW_DAILY_MAX', '2e3'], ['REVIEW_API_KEY', 'has space'], ['REVIEW_API_KEY', 'a\x01b'], ['REVIEW_API_KEY', 'a\x1fb'], ['REVIEW_API_KEY', 'a\x7fb'], ['REVIEW_API_KEY', 'a\0b'],
  ['DRAFT_USER_DAILY_MAX', '-1'], ['DRAFT_USER_DAILY_MAX', '1.5'], ['DRAFT_USER_DAILY_MAX', 'ten'],
  ['DRAFT_DAILY_MAX', '-3'], ['DRAFT_DAILY_MAX', '2.5'], ['DRAFT_DAILY_MAX', 'abc'], ['DRAFT_DAILY_MAX', '1e3'],
])('settingsFromEnv：%s=%j は誤り。メッセージにキーの名前を入れ、値を入れない', (key, bad) => {
  let msg = '';
  try { settingsFromEnv({ [key]: bad }); } catch (e) { msg = (e as Error).message; }
  expect(msg).toContain(key);
  expect(msg).not.toContain(bad);
});

test('renderConfigPhp も、形の違う値を拒否する（値は出さない）', () => {
  const bad = ['ZZZ', 'abc'];
  for (const v of [
    { ...base(), adminUsers: 'ZZZ' }, { ...base(), accountsMax: -1 }, { ...base(), accountsMax: 1.5 },
    { ...base(), review: { ...base().review, dailyMax: -1 } }, { ...base(), review: { ...base().review, model: '' } },
    { ...base(), draft: { userDailyMax: -1, dailyMax: 200 } }, { ...base(), draft: { userDailyMax: 10, dailyMax: 1.5 } },
    { ...base(), draft: { userDailyMax: Number.NaN, dailyMax: 200 } },
  ]) {
    let msg = '';
    try { renderConfigPhp(v); } catch (e) { msg = (e as Error).message; }
    expect(msg).not.toBe('');
    for (const b of bad) expect(msg).not.toContain(b);
  }
});
