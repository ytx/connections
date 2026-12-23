import { expect, test } from 'vitest';
import { resolveSecure } from '../src/secureMode.js';

test('FTP_INSECURE が無ければ FTPS（true）', () => {
  expect(resolveSecure({ APP_URL: 'https://connections.example.com' })).toBe(true);
  expect(resolveSecure({ APP_URL: 'http://localhost:22408' })).toBe(true);
});

test('FTP_INSECURE=1 かつ APP_URL が http://localhost なら false', () => {
  expect(resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhost:22408' })).toBe(false);
  expect(resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhost/x' })).toBe(false);
  expect(resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhost' })).toBe(false);
});

test('FTP_INSECURE があっても APP_URL が https ならエラー', () => {
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'https://connections.example.com' })).toThrow();
});

test('APP_URL が http://localhost.evil.example 型ならエラー', () => {
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhost.evil.example' })).toThrow();
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhostx:80' })).toThrow();
});

test('FTP_INSECURE が 1 以外ならエラー、APP_URL が無くてもエラー', () => {
  expect(() => resolveSecure({ FTP_INSECURE: '0', APP_URL: 'http://localhost:1' })).toThrow();
  expect(() => resolveSecure({ FTP_INSECURE: '1' })).toThrow();
});

test('FTP_INSECURE が空文字・0・true ならエラー（定義されていれば、1 と localhost のときだけ許す）', () => {
  for (const v of ['', '0', 'true']) {
    expect(() => resolveSecure({ FTP_INSECURE: v, APP_URL: 'http://localhost:26408' })).toThrow();
  }
});

test('APP_URL は URL として解釈する（userinfo や別のホストを通さない）', () => {
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://localhost:1@evil.example' })).toThrow();
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'http://user@localhost' })).toThrow();
  expect(() => resolveSecure({ FTP_INSECURE: '1', APP_URL: 'not a url' })).toThrow();
  for (const u of ['http://localhost', 'http://localhost:26408', 'http://localhost/', 'HTTP://LOCALHOST:26408']) {
    expect(resolveSecure({ FTP_INSECURE: '1', APP_URL: u })).toBe(false);
  }
});
