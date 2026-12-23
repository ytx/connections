import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { renderConfigPhp, type ConfigValues } from '../src/configPhp.js';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const token = '0123456789abcdef'.repeat(2);

function base(password = 'pw'): ConfigValues {
  return {
    env: 'staging', appUrl: 'https://connections.example.com', release: 'r1', deployToken: token,
    db: { host: 'db.example.com', port: 3306, name: 'connections', user: 'u', password },
    googleClientId: '000000000000-test.apps.googleusercontent.com', allowedEmails: 'user@example.com',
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

test('設定の形が Config の期待どおり', () => {
  const got = evalPhp(renderConfigPhp(base()));
  expect(got).toEqual({
    env: 'staging', app_url: 'https://connections.example.com', release: 'r1', deploy_token: token,
    db: { host: 'db.example.com', port: 3306, name: 'connections', user: 'u', password: 'pw' },
    google: { client_id: '000000000000-test.apps.googleusercontent.com' },
    auth: { allowed_emails: 'user@example.com' },
  });
  expect(typeof (got as { db: { port: unknown } }).db.port).toBe('number');
});

test('port が整数でなければ拒否する', () => {
  expect(() => renderConfigPhp({ ...base(), db: { ...base().db, port: 1.5 } })).toThrow();
  expect(() => renderConfigPhp({ ...base(), db: { ...base().db, port: NaN } })).toThrow();
});

test('google.client_id と auth.allowed_emails が元の値と一致する', () => {
  const got = evalPhp(renderConfigPhp({ ...base(), allowedEmails: 'a@example.com, b@example.com' })) as
    { google: { client_id: string }; auth: { allowed_emails: string } };
  expect(got.google.client_id).toBe('000000000000-test.apps.googleusercontent.com');
  expect(got.auth.allowed_emails).toBe('a@example.com, b@example.com');
});

test('allowedEmails の引用符や空の値が、そのまま戻る', () => {
  for (const v of ['a\'b@example.com, "c"@example.com', '', "x'); system('id'); //", 'a\\b']) {
    const got = evalPhp(renderConfigPhp({ ...base(), allowedEmails: v })) as { auth: { allowed_emails: string } };
    expect(got.auth.allowed_emails).toBe(v);
  }
});

test('googleClientId が形に合わなければ拒否する。メッセージに値を入れない', () => {
  for (const bad of ["'; phpinfo(); //", '', 'abc.apps.googleusercontent.com.evil', 'A-1.apps.googleusercontent.com', ' 1-a.apps.googleusercontent.com']) {
    let msg = '';
    try { renderConfigPhp({ ...base(), googleClientId: bad }); } catch (e) { msg = (e as Error).message; }
    expect(msg, JSON.stringify(bad)).not.toBe('');
    if (bad) expect(msg).not.toContain(bad.trim() || 'x');
    expect(msg).toContain('GOOGLE_CLIENT_ID');
  }
});
