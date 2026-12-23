import { expect, test } from 'vitest';
import { allowedEmailsSecrets, deployDirSecrets, maskSecrets } from '../src/mask.js';

const secrets = ['ftp.host-name.example', 'acct-user', 'S3cret!pw', ...deployDirSecrets('web/x.example.com/')];
const leaks = (out: string) => secrets.filter((s) => s.length > 3 && out.includes(s));

test('末尾スラッシュの DEPLOY_DIR でも、サーバのメッセージが伏せ字になる', () => {
  for (const msg of ['550 web/x.example.com: No such file', '550 web/x.example.com/: No such file',
    '550 x.example.com: No such file', 'cannot cd to web/x.example.com/sub']) {
    const out = maskSecrets(msg, secrets);
    expect(leaks(out), msg).toEqual([]);
    expect(out).not.toContain('x.example.com');
  }
});

test('括弧なしの IPv6 と IPv4 とポートを伏せる', () => {
  for (const msg of ['connect ECONNREFUSED 2001:db8::1:21', 'connect ECONNREFUSED 203.0.113.5:21',
    'connect ETIMEDOUT [2001:db8::1]:21', 'connect ECONNREFUSED ::1:21']) {
    const out = maskSecrets(msg, secrets);
    expect(out, msg).not.toMatch(/203\.0\.113|2001|db8|::1/);
  }
});

test('パスワードや利用者名を含むメッセージを伏せる', () => {
  const out = maskSecrets('530 Login failed for acct-user with S3cret!pw at ftp.host-name.example', secrets);
  expect(leaks(out)).toEqual([]);
});

test('空文字と短い値が渡されても壊れない', () => {
  expect(maskSecrets('abc def', ['', 'a', 'ab', 'abc'])).toBe('abc def');
  expect(maskSecrets('abc def', [])).toBe('abc def');
});

test('長い値から先に置き換える', () => {
  const out = maskSecrets('x web/x.example.com y', ['x.example.com', 'web/x.example.com']);
  expect(out).not.toContain('example');
  expect(out).not.toContain('web/');
});

test('deployDirSecrets は、検査後の値、ドメイン、web/ を除いた部分を含む', () => {
  const s = deployDirSecrets('web/x.example.com/');
  expect(s).toEqual(expect.arrayContaining(['web/x.example.com/', 'web/x.example.com', 'x.example.com']));
});

test('ALLOWED_EMAILS は、全体と、カンマで分けたそれぞれを伏せる', () => {
  const list = ' user@example.com ,other@example.org,, ';
  const s = ['000000000000-trial.apps.googleusercontent.com', ...allowedEmailsSecrets(list)];
  const out = maskSecrets('a user@example.com b other@example.org c 000000000000-trial.apps.googleusercontent.com d', s);
  expect(out).not.toMatch(/example|googleusercontent/);
  expect(out).toBe('a *** b *** c *** d');
});

test('allowedEmailsSecrets は空の値と空の要素を返さない。全体も返す', () => {
  expect(allowedEmailsSecrets('')).toEqual([]);
  const r = allowedEmailsSecrets('a@example.com, ,b@example.com');
  expect(r).toEqual(expect.arrayContaining(['a@example.com, ,b@example.com', 'a@example.com', 'b@example.com']));
  expect(r).not.toContain('');
  expect(r).not.toContain(' ');
});

test('短い要素は誤爆を避けて伏せない。長いものを含むアドレスは長い方から伏せる', () => {
  expect(maskSecrets('a@b ok', ['a@b'])).toBe('a@b ok');
  const out = maskSecrets('xx user@example.com yy', ['user@example.com', 'example.com']);
  expect(out).toBe('xx *** yy');
});
