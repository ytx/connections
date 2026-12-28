import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { deploy, MANIFEST_PATH, MARKER_FILE, MarkerMissingError, sendOrder } from '../src/deploy.js';
import { buildManifest } from '../src/manifest.js';
import type { Remote } from '../src/remote.js';

class FakeRemote implements Remote {
  files = new Map<string, Buffer>();
  writes: string[] = [];
  removes: string[] = [];
  failOnWrite: number | null = null;   // n 回目（1 始まり）の write を失敗させる（マニフェスト以外）
  failManifestAt: number | null = null; // n 回目（1 始まり）のマニフェストの write を失敗させる
  private manifestCount = 0;
  failRemove: string | null = null;    // このパスの remove を失敗させる
  chmods: Array<[string, string]> = [];
  events: string[] = [];               // write / chmod / remove の呼ばれた順
  failChmod = false;
  private count = 0;
  async read(p: string) { return this.files.get(p) ?? null; }
  async write(p: string, d: Buffer) {
    if (p === MANIFEST_PATH) {
      this.manifestCount++;
      if (this.failManifestAt === this.manifestCount) throw new Error('manifest write failed');
    } else {
      this.count++;
      if (this.failOnWrite === this.count) { this.files.set(p, Buffer.from('partial')); throw new Error('boom'); }
    }
    this.writes.push(p);
    this.events.push(`write ${p}`);
    this.files.set(p, d);
  }
  async chmod(p: string, mode: string) {
    this.events.push(`chmod ${p} ${mode}`);
    if (this.failChmod) throw new Error('chmod failed');
    this.chmods.push([p, mode]);
  }
  async remove(p: string) {
    if (p === this.failRemove) throw new Error('remove failed');
    this.removes.push(p); this.files.delete(p);
  }
  async close() {}
  marker(content = 'connections-app') { this.files.set(MARKER_FILE, Buffer.from(content)); }
  manifest() { return JSON.parse(this.files.get(MANIFEST_PATH)!.toString()) as { files: Record<string, string> }; }
  nonMeta() { return [...this.files.keys()].filter((k) => k !== MANIFEST_PATH && k !== MARKER_FILE).sort(); }
}

let dist: string;
async function put(rel: string, content: string) {
  const f = join(dist, rel);
  await mkdir(join(f, '..'), { recursive: true });
  await writeFile(f, content);
}
beforeEach(async () => {
  dist = await mkdtemp(join(tmpdir(), 'dist-'));
  await put('index.html', 'idx'); await put('.htaccess', 'ht');
  await put('assets/a.js', 'a'); await put('api/index.php', 'p'); await put('_private/src/x.php', 'x');
});
afterEach(async () => { await rm(dist, { recursive: true, force: true }); });
const noop = () => {};

test('目印がなければ何も書かない', async () => {
  const r = new FakeRemote();
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow(MarkerMissingError);
  expect(r.writes).toHaveLength(0); expect(r.removes).toHaveLength(0);
});

test('目印の中身が違えば何も書かない', async () => {
  const r = new FakeRemote(); r.marker('other');
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow(MarkerMissingError);
  expect(r.writes).toHaveLength(0); expect(r.removes).toHaveLength(0);
});

test('初回は全部を送り、マニフェストを書く', async () => {
  const r = new FakeRemote(); r.marker();
  const plan = await deploy({ distDir: dist, remote: r, log: noop });
  expect(plan.upload).toHaveLength(5);
  expect(r.nonMeta()).toEqual(['.htaccess', '_private/src/x.php', 'api/index.php', 'assets/a.js', 'index.html']);
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
  expect(r.removes).toHaveLength(0);
});

test('2 回目は変わった分だけ送り、なくなった分を消す', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  r.writes = [];
  await rm(join(dist, 'assets/a.js')); await put('index.html', 'idx2');
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.writes.filter((w) => w !== MANIFEST_PATH)).toEqual(['index.html']);
  expect(r.removes).toEqual(['assets/a.js']);
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
});

test('_private/var/ と目印は消さない', async () => {
  const r = new FakeRemote(); r.marker();
  const prev = { version: 1, files: { '_private/var/x.log': 'h', '.connections-app': 'h', 'old.txt': 'h' } };
  r.files.set(MANIFEST_PATH, Buffer.from(JSON.stringify(prev)));
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.removes).toEqual(['old.txt']);
});

test('マニフェストの細工されたパスは消さない', async () => {
  const r = new FakeRemote(); r.marker();
  const prev = { version: 1, files: { '../other/x': 'h', '/etc/x': 'h', 'a/../../y': 'h', './z': 'h', 'ok.txt': 'h' } };
  r.files.set(MANIFEST_PATH, Buffer.from(JSON.stringify(prev)));
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.removes).toEqual(['ok.txt']);
});

test('dist に _private/var/ のファイルがあれば止まる', async () => {
  const r = new FakeRemote(); r.marker();
  await put('_private/var/leak.txt', 'x');
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow();
  expect(r.writes).toHaveLength(0);
});

test('dist に目印があれば止まる', async () => {
  const r = new FakeRemote(); r.marker();
  await put('.connections-app', 'x');
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow();
  expect(r.writes).toHaveLength(0);
});

test('途中で失敗したら、本当のハッシュを持つのは送れた分だけ', async () => {
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 3;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  const real = (await buildManifest(dist)).files;
  const order = ['.htaccess', '_private/src/x.php', 'api/index.php', 'assets/a.js', 'index.html'];
  const got = r.manifest().files;
  expect(Object.keys(got).sort()).toEqual([...order].sort());
  expect(got['.htaccess']).toBe(real['.htaccess']);
  expect(got['_private/src/x.php']).toBe(real['_private/src/x.php']);
  for (const p of ['api/index.php', 'assets/a.js', 'index.html']) expect(got[p], p).toBe('');
  expect(r.removes).toHaveLength(0);
});

test('送信の前に、全パスを印（空文字）にしたマニフェストを書く', async () => {
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 1;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  const got = r.manifest().files;
  expect(Object.keys(got).sort()).toEqual(['.htaccess', '_private/src/x.php', 'api/index.php', 'assets/a.js', 'index.html']);
  expect(Object.values(got).every((h) => h === '')).toBe(true);
  expect(r.writes[0]).toBe(MANIFEST_PATH);   // 最初の書き込みはマニフェスト
});

test('送信の前の印のマニフェストが書けなければ、何も送らない', async () => {
  const r = new FakeRemote(); r.marker(); r.failManifestAt = 1;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow();
  expect(r.writes.filter((w) => w !== MANIFEST_PATH)).toHaveLength(0);
});

test('中断された版のあとで dist を前の版に戻しても、壊れたファイルを送り直す', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });          // v1
  await put('api/index.php', 'v2p'); await put('assets/a.js', 'v2a');
  r.failOnWrite = 2; (r as unknown as { count: number }).count = 0;   // api → assets の順。assets/a.js で失敗
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  expect(r.files.get('assets/a.js')!.toString()).toBe('partial');
  await put('api/index.php', 'p'); await put('assets/a.js', 'a');  // v1 に戻す
  r.failOnWrite = null; r.writes = [];
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.writes).toContain('assets/a.js');
  expect(r.files.get('assets/a.js')!.toString()).toBe('a');
  expect(r.files.get('api/index.php')!.toString()).toBe('p');
});

test('印のついたパスが dist から無くなっていれば、消す', async () => {
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 3;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  await rm(join(dist, 'assets/a.js'));
  r.failOnWrite = null;
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.removes).toContain('assets/a.js');
});

test('消すのに失敗したら、失敗した分と残りを記録に残して止まる', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  await rm(join(dist, 'assets/a.js')); await rm(join(dist, 'api/index.php')); await rm(join(dist, '.htaccess'));
  r.failRemove = 'assets/a.js';   // 消す順は '.htaccess', 'api/index.php', 'assets/a.js' の並び（辞書順）
  r.writes = [];
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('remove failed');
  expect(r.removes).toEqual(['.htaccess', 'api/index.php']);        // 先に消せた分
  const files = r.manifest().files;
  expect(files['assets/a.js']).toBeDefined();                       // 失敗した分は残る
  expect(files['.htaccess']).toBeUndefined();                       // 消せた分は残らない
  expect(files['api/index.php']).toBeUndefined();
  r.failRemove = null;
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.removes).toContain('assets/a.js');
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
});

test('消す順で、あとのパスが失敗したとき、まだ消していないパスも記録に残る', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  await rm(join(dist, 'assets/a.js')); await rm(join(dist, 'api/index.php')); await rm(join(dist, '.htaccess'));
  r.failRemove = 'api/index.php';
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('remove failed');
  const files = r.manifest().files;
  expect(files['api/index.php']).toBeDefined();
  expect(files['assets/a.js']).toBeDefined();     // まだ消していない
  expect(files['.htaccess']).toBeUndefined();     // 先に消せた
});

test('失敗のとき、前回の記録のうち上書きしていないものは残る', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  await put('index.html', 'new'); await put('api/index.php', 'new'); await rm(join(dist, 'assets/a.js'));
  r.failOnWrite = 2; // 1 回目の呼び出しカウントは累積なので、現在値から数える
  (r as unknown as { count: number }).count = 0;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  const files = r.manifest().files;
  expect(files['assets/a.js']).toBeDefined();   // まだ消していないので記録に残る
  expect(r.removes).toHaveLength(0);
});

test('失敗の後でやり直すと、最後は dist と同じになる', async () => {
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 3;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow();
  r.failOnWrite = null;
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
  expect(r.nonMeta()).toEqual(Object.keys((await buildManifest(dist)).files).sort());
});

test('index.html は最後に送る', async () => {
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  const order = r.writes.filter((w) => w !== MANIFEST_PATH);
  expect(order.at(-1)).toBe('index.html');
  const idx = (p: string) => order.indexOf(p);
  expect(idx('_private/src/x.php')).toBeLessThan(idx('api/index.php'));
  expect(idx('api/index.php')).toBeLessThan(idx('assets/a.js'));
  expect(r.writes.at(-1)).toBe(MANIFEST_PATH);
});

test('壊れたマニフェストでは止まる', async () => {
  const r = new FakeRemote(); r.marker();
  r.files.set(MANIFEST_PATH, Buffer.from('not json'));
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow();
  expect(r.writes).toHaveLength(0);
});

test('マニフェストが読めなかったら（通信エラー）初回とみなさず止まる', async () => {
  const r = new FakeRemote(); r.marker();
  const orig = r.read.bind(r);
  r.read = async (p: string) => { if (p === MANIFEST_PATH) throw new Error('net'); return orig(p); };
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('net');
  expect(r.writes).toHaveLength(0);
});

test('マニフェストの書き込みが失敗したら、元のエラーとあわせて伝える', async () => {
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 2; r.failManifestAt = 2;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow(/boom[\s\S]*manifest write failed|manifest write failed[\s\S]*boom/);
});

test('log にホスト名やフォルダ名が出ない', async () => {
  const r = new FakeRemote(); r.marker();
  const lines: string[] = [];
  await deploy({ distDir: dist, remote: r, log: (l) => lines.push(l) });
  const known = ['.htaccess', '_private/src/x.php', 'api/index.php', 'assets/a.js', 'index.html'];
  expect(lines.length).toBeGreaterThan(0);
  for (const l of lines) {
    const ok = known.some((k) => l.includes(k)) || /^[^/]*\d+[^/]*$/.test(l);
    expect(ok, l).toBe(true);
    expect(l).not.toContain(tmpdir());
  }
});

const CONFIG = '_private/config.php';

test('config.php は書いた直後に chmod 600 を 1 回だけ呼ぶ', async () => {
  await put(CONFIG, '<?php return [];');
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.chmods).toEqual([[CONFIG, '600']]);
  const i = r.events.indexOf(`write ${CONFIG}`);
  expect(i).toBeGreaterThanOrEqual(0);
  expect(r.events[i + 1]).toBe(`chmod ${CONFIG} 600`);
  expect(r.manifest().files[CONFIG]).toBe((await buildManifest(dist)).files[CONFIG]);
});

test('config.php が変わっていなければ、2 回目は chmod しない', async () => {
  await put(CONFIG, '<?php return [];');
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  r.chmods = [];
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.chmods).toHaveLength(0);
});

test('chmod が失敗したら deploy は失敗し、config.php は印のまま（次回また送る）', async () => {
  await put(CONFIG, '<?php return [];');
  const r = new FakeRemote(); r.marker(); r.failChmod = true;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('chmod failed');
  expect(r.manifest().files[CONFIG]).toBe('');
  r.failChmod = false; r.writes = [];
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.writes).toContain(CONFIG);
  expect(r.chmods).toEqual([[CONFIG, '600']]);
  expect(r.manifest().files[CONFIG]).toBe((await buildManifest(dist)).files[CONFIG]);
});

test('送る順: _private/.htaccess → 他の .htaccess → _private/ → api/ → そのほか → index.html', async () => {
  await put('_private/.htaccess', 'deny'); await put('api/.htaccess', 'h'); await put('assets/.htaccess', 'h');
  await put('api/public.php', 'p'); await put('zzz.txt', 'z');
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  const order = r.writes.filter((w) => w !== MANIFEST_PATH);
  expect(order).toEqual([
    '_private/.htaccess',
    '.htaccess', 'api/.htaccess', 'assets/.htaccess',
    '_private/src/x.php',
    'api/index.php', 'api/public.php',
    'assets/a.js', 'zzz.txt',
    'index.html',
  ]);
});

test('sw.js は、index.html の後、いちばん最後に送る（index.html → sw.js の順）', () => {
  expect(sendOrder(['index.html', 'sw.js', 'assets/a.js', '.htaccess']).slice(-2)).toEqual(['index.html', 'sw.js']);
  // 辞書順で sw.js より後ろのファイルがあっても、sw.js がいちばん最後
  expect(sendOrder(['sw.js', 'index.html', 'zzz.txt', 'assets/a.js'])).toEqual(['assets/a.js', 'zzz.txt', 'index.html', 'sw.js']);
});

test('初回: 最初の書き込みは _private/.htaccess、2 番目がマニフェスト', async () => {
  await put('_private/.htaccess', 'deny');
  const r = new FakeRemote(); r.marker();
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.writes[0]).toBe('_private/.htaccess');
  expect(r.writes[1]).toBe(MANIFEST_PATH);
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
});

test('初回で _private/.htaccess が送れなければ、ほかには何も書かない', async () => {
  await put('_private/.htaccess', 'deny');
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 1;
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  expect(r.writes).toHaveLength(0);
  expect(r.files.has(MANIFEST_PATH)).toBe(false);
  // 次回は、初回として、また最初から送れる
  r.failOnWrite = null;
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
});

test('初回で _private/.htaccess のあとに途中で止まっても、次回は dist と同じになる', async () => {
  await put('_private/.htaccess', 'deny');
  const r = new FakeRemote(); r.marker(); r.failOnWrite = 3;   // .htaccess（1）、次（2）、その次（3）で失敗
  await expect(deploy({ distDir: dist, remote: r, log: noop })).rejects.toThrow('boom');
  expect(r.manifest().files['_private/.htaccess']).toBe((await buildManifest(dist)).files['_private/.htaccess']);
  r.failOnWrite = null;
  await deploy({ distDir: dist, remote: r, log: noop });
  expect(r.manifest().files).toEqual((await buildManifest(dist)).files);
});
