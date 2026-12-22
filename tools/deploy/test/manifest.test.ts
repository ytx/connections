import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { buildManifest, planSync, type Manifest } from '../src/manifest.js';

const m = (files: Record<string, string>): Manifest => ({ version: 1, files });

test('初回は全部を送り、何も消さない', () => {
  const plan = planSync(null, m({ b: '2', a: '1' }));
  expect(plan.upload.sort()).toEqual(['a', 'b']);
  expect(plan.remove).toEqual([]);
});

test('変わったものと増えたものだけを送る', () => {
  const plan = planSync(m({ a: '1', b: '2' }), m({ a: '1', b: '3', c: '4' }));
  expect(plan.upload.sort()).toEqual(['b', 'c']);
  expect(plan.remove).toEqual([]);
});

test('なくなったものを消す', () => {
  const plan = planSync(m({ a: '1', b: '2' }), m({ a: '1' }));
  expect(plan.upload).toEqual([]);
  expect(plan.remove).toEqual(['b']);
});

test('変わっていなければ何もしない', () => {
  const plan = planSync(m({ a: '1' }), m({ a: '1' }));
  expect(plan).toEqual({ upload: [], remove: [] });
});

test('buildManifest は相対パスを / 区切りで返し、隠しファイルも含む', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mf-'));
  try {
    await mkdir(join(dir, 'sub', 'deep'), { recursive: true });
    await writeFile(join(dir, '.htaccess'), 'x');
    await writeFile(join(dir, 'sub', 'deep', 'f.txt'), 'hello');
    const mf = await buildManifest(dir);
    expect(Object.keys(mf.files).sort()).toEqual(['.htaccess', 'sub/deep/f.txt']);
    expect(mf.files['sub/deep/f.txt']).toBe(createHash('sha256').update('hello').digest('hex'));
    expect(mf.version).toBe(1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
