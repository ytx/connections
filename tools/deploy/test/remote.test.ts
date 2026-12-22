import { expect, test } from 'vitest';
import { connectFtps, isSafeRelPath } from '../src/remote.js';

test('制御文字（CR/LF/NUL/DEL）を含むパスは安全でない', () => {
  for (const p of ['a\r\nDELE x', 'a\nb', 'a\rb', 'a\0b', 'a\x1fb', 'a\x7fb', '\tx']) {
    expect(isSafeRelPath(p), JSON.stringify(p)).toBe(false);
  }
  expect(isSafeRelPath('a/b.txt')).toBe(true);
  expect(isSafeRelPath('_private/config.php')).toBe(true);
});

test("baseDir '.' は、既定では（つなぐ前に）拒否する", async () => {
  // allowLoginRoot なしなら、ネットワークに触れる前に例外になる
  await expect(connectFtps({ host: '192.0.2.1', user: 'u', password: 'p', baseDir: '.', secure: true }))
    .rejects.toThrow('不正なパス');
  await expect(connectFtps({ host: '192.0.2.1', user: 'u', password: 'p', baseDir: '.', secure: true, allowLoginRoot: false }))
    .rejects.toThrow('不正なパス');
});
