import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'basic-ftp';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { deploy, MANIFEST_PATH } from '../src/deploy.js';
import { buildManifest } from '../src/manifest.js';
import { connectFtps, type Remote } from '../src/remote.js';

const host = process.env.FTP_TEST_HOST;
const user = process.env.FTP_TEST_USER ?? 'deploy';
const password = process.env.FTP_TEST_PASSWORD ?? 'deploy-pass';

describe.skipIf(!host)('FTP 結合テスト', () => {
  let dist: string;
  const open = (baseDir: string): Promise<Remote> =>
    connectFtps({ host: host!, user, password, baseDir, secure: false, allowLoginRoot: baseDir === '.' });

  beforeAll(async () => {
    dist = await mkdtemp(join(tmpdir(), 'ftp-dist-'));
    await mkdir(join(dist, 'assets'), { recursive: true });
    await mkdir(join(dist, '_private/src'), { recursive: true });
    await writeFile(join(dist, 'index.html'), 'idx');
    await writeFile(join(dist, '.htaccess'), 'ht');
    await writeFile(join(dist, 'assets/a.js'), 'a');
    await writeFile(join(dist, 'assets/b.js'), 'b');
    await writeFile(join(dist, '_private/src/x.php'), 'x');
    await writeFile(join(dist, '_private/.htaccess'), 'deny');
    await writeFile(join(dist, '_private/config.php'), '<?php return [];');
  });
  afterAll(async () => { await rm(dist, { recursive: true, force: true }); });

  test('目印を置いたフォルダに 2 回デプロイし、隣のフォルダが変わらない', async () => {
    const run = Date.now().toString(36);
    const neighbour = `other-site-${run}`;
    const target = `a${run}.example.com`;
    const root = await open('.');
    await root.write(`${neighbour}/index.html`, Buffer.from('neighbour'));
    await root.write(`${neighbour}/sub/keep.txt`, Buffer.from('keep'));
    await root.write(`${target}/.connections-app`, Buffer.from('connections-app\n'));
    await root.write(`${target}/_private/var/state.log`, Buffer.from('runtime'));

    const log = () => {};
    const r1 = await open(target);
    await deploy({ distDir: dist, remote: r1, log });
    await r1.close();

    await rm(join(dist, 'assets/b.js'));
    await writeFile(join(dist, 'index.html'), 'idx2');
    const r2 = await open(target);
    await deploy({ distDir: dist, remote: r2, log });

    const expected = await buildManifest(dist);
    for (const [p] of Object.entries(expected.files)) {
      const got = await r2.read(p);
      expect(got, p).not.toBeNull();
    }
    expect((await r2.read('index.html'))!.toString()).toBe('idx2');
    expect(await r2.read('assets/b.js')).toBeNull();
    expect((await r2.read('_private/var/state.log'))!.toString()).toBe('runtime');
    const mf = JSON.parse((await r2.read(MANIFEST_PATH))!.toString());
    expect(mf.files).toEqual(expected.files);
    await r2.close();

    // config.php は、デプロイ後に rw-------（600）になっている
    const c = new Client();
    await c.access({ host: host!, user, password, secure: false });
    const list = await c.list(`${target}/_private`);
    const cfg = list.find((f) => f.name === 'config.php');
    expect(cfg?.permissions).toEqual({ user: 6, group: 0, world: 0 });
    expect(list.find((f) => f.name === '.htaccess')).toBeDefined();
    c.close();

    expect((await root.read(`${neighbour}/index.html`))!.toString()).toBe('neighbour');
    expect((await root.read(`${neighbour}/sub/keep.txt`))!.toString()).toBe('keep');
    expect(await root.read(`${neighbour}/.connections-app`)).toBeNull();
    expect(await root.read(`${neighbour}/_private/var/deploy-manifest.json`)).toBeNull();
    await root.close();
  });

  test('baseDir の外を指すパスは拒否する', async () => {
    const r = await open('.');
    await expect(r.write('../other-site/x', Buffer.from('x'))).rejects.toThrow();
    await expect(r.remove('../other-site/x')).rejects.toThrow();
    await expect(r.read('/etc/passwd')).rejects.toThrow();
    await r.close();
  });

  test('remove は、ないファイルは成功、消せないファイルはエラーにする', async () => {
    const run = Date.now().toString(36);
    const dir = `rm${run}.example.com`;
    const root = await open('.');
    await root.write(`${dir}/ro/f.txt`, Buffer.from('x'));
    await root.write(`${dir}/ok.txt`, Buffer.from('x'));
    await root.remove(`${dir}/nothing.txt`);          // ない → 成功
    await root.remove(`${dir}/nodir/nothing.txt`);    // 親もない → 成功
    await root.remove(`${dir}/ok.txt`);
    expect(await root.read(`${dir}/ok.txt`)).toBeNull();
    // フォルダを書き込み禁止にして、消せない状況を作る（basic-ftp で直接）
    const c = new Client(); 
    await c.access({ host: host!, user, password, secure: false });
    await c.send(`SITE CHMOD 555 ${dir}/ro`);
    c.close();
    await expect(root.remove(`${dir}/ro/f.txt`)).rejects.toThrow();
    expect(await root.read(`${dir}/ro/f.txt`)).not.toBeNull();   // サーバに残っている
    await root.close();
  });
});
