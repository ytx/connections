import { expect, test } from 'vitest';
import { DeployDirError, validateDeployDir } from '../src/deployDir.js';

test.each(['', '/', '.', '..', 'web', 'web/', '/web/a.example.com', '../a.example.com',
  'a.example.com/..', 'a.example.com/sub', 'A.example.com', 'web/web/a.example.com', 'localhost', ' a.example.com'])(
  '%j は拒否する', (dir) => {
    expect(() => validateDeployDir(dir)).toThrow(DeployDirError);
  });

test.each([
  ['connections.example.com', 'connections.example.com'],
  ['web/connections.example.com', 'web/connections.example.com'],
  ['connections.example.com/', 'connections.example.com'],
])('%j は受け付ける', (dir, expected) => {
  expect(validateDeployDir(dir)).toBe(expected);
});

test('エラーのメッセージに入力値を含めない', () => {
  expect.assertions(2);
  try { validateDeployDir('secret.example.com/x'); } catch (e) {
    expect(e).toBeInstanceOf(DeployDirError);
    expect((e as Error).message).not.toContain('secret');
  }
});
