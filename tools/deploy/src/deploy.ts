import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildManifest, planSync, type Manifest, type SyncPlan } from './manifest.js';
import { isSafeRelPath, type Remote } from './remote.js';

export const MARKER_FILE = '.connections-app';
export const MARKER_PREFIX = 'connections-app';
export const MANIFEST_PATH = '_private/var/deploy-manifest.json';
export const PROTECTED = ['.connections-app', '_private/var/'];
export class MarkerMissingError extends Error {}

// 送らない・消さないパス（大文字小文字の違いも同じとみなす）
export function isProtected(path: string): boolean {
  const p = path.toLowerCase();
  return PROTECTED.some((x) => {
    const q = x.toLowerCase();
    return q.endsWith('/') ? p.startsWith(q) || p === q.slice(0, -1) : p === q;
  });
}

function parseManifest(buf: Buffer): Manifest {
  let v: unknown;
  try {
    v = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('サーバ上のマニフェストが壊れている（JSON として読めない）。送らずに止める');
  }
  const m = v as { version?: unknown; files?: unknown };
  const ok = typeof v === 'object' && v !== null && m.version === 1 &&
    typeof m.files === 'object' && m.files !== null && !Array.isArray(m.files) &&
    Object.values(m.files).every((h) => typeof h === 'string');
  if (!ok) throw new Error('サーバ上のマニフェストの形が正しくない。送らずに止める');
  return v as Manifest;
}

// 書き込みの前の検査と差分の計算。サーバには読むだけ（dry-run もこれを使う）
export async function planDeploy(o: { distDir: string; remote: Remote }):
  Promise<{ plan: SyncPlan; prev: Manifest | null; next: Manifest }> {
  // 1. 目印。どの書き込みよりも先
  const marker = await o.remote.read(MARKER_FILE);
  if (marker === null || !marker.toString('utf8').startsWith(MARKER_PREFIX)) {
    throw new MarkerMissingError('送り先に目印のファイルがない、または中身が違う。何も送らない');
  }
  // 2. 前回の記録。「ない」は初回、読めなかったことは read が例外にして止まる
  const raw = await o.remote.read(MANIFEST_PATH);
  const prev = raw === null ? null : parseManifest(raw);
  // 3. 差分
  const next = await buildManifest(o.distDir);
  for (const p of Object.keys(next.files)) {
    if (!isSafeRelPath(p)) throw new Error('dist に不正なパスのファイルがある');
    if (isProtected(p)) throw new Error(`dist に送ってはいけないパスがある: ${p}`);
  }
  const plan = planSync(prev, next);
  // 細工された記録で、フォルダの外や守るべきパスを消さない
  plan.remove = plan.remove.filter((p) => isSafeRelPath(p) && !isProtected(p));
  return { plan, prev, next };
}

// _private/ → api/ → そのほか → index.html の順
function rank(p: string): number {
  if (p === 'index.html') return 3;
  if (p.startsWith('_private/')) return 0;
  if (p.startsWith('api/')) return 1;
  return 2;
}
function sendOrder(paths: string[]): string[] {
  return [...paths].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

export async function deploy(o: { distDir: string; remote: Remote; log: (line: string) => void }): Promise<SyncPlan> {
  const { distDir, remote, log } = o;
  const { plan, prev, next } = await planDeploy({ distDir, remote });
  log(`送る ${plan.upload.length} 件、消す ${plan.remove.length} 件`);

  // 手元のマニフェストの写し。前回の記録から始めて、1 件送るたびに今回の値へ上書きする。
  // 前回の記録のうち不正なパスと守るべきパスは引き継がない
  const current: Record<string, string> = {};
  for (const [p, h] of Object.entries(prev?.files ?? {})) {
    if (isSafeRelPath(p) && !isProtected(p)) current[p] = h;
  }
  const writeManifest = (files: Record<string, string>) =>
    remote.write(MANIFEST_PATH, Buffer.from(JSON.stringify({ version: 1, files }, null, 1)));
  const failWith = async (err: unknown): Promise<never> => {
    try {
      await writeManifest(current);
    } catch (m) {
      const a = err instanceof Error ? err.message : String(err);
      const b = m instanceof Error ? m.message : String(m);
      throw new Error(`${a}（さらに、途中までの記録の書き込みにも失敗した: ${b}）`, { cause: err });
    }
    throw err;
  };

  // 5. 送る。まず、今回送るすべてのパスを「どのハッシュとも一致しない印」（''）にして記録する。
  // 送信の途中で止まっても（強制終了も含む）、半分だけ上書きされたかもしれないファイルを、
  // 次回は必ず送り直す（dist にもう無ければ消す）ため
  const order = sendOrder(plan.upload);
  for (const p of order) current[p] = '';
  if (order.length > 0) await writeManifest(current);   // 書けなければ、まだ何も送っていないので、そのまま止まる
  for (const p of order) {
    try {
      await remote.write(p, await readFile(join(distDir, p)));
    } catch (e) {
      return failWith(e);   // 送れた分は本当のハッシュ、失敗した分とまだの分は印のまま
    }
    current[p] = next.files[p]!;
    log(`送った: ${p}`);
  }

  // 6. 消す。失敗したら、消せた分を外した記録を書いて止まる（失敗した分と残りは記録に残る）
  for (const p of plan.remove) {
    try {
      await remote.remove(p);
    } catch (e) {
      return failWith(e);
    }
    delete current[p];
    log(`消した: ${p}`);
  }

  // 7. 記録
  await writeManifest(next.files);
  return plan;
}
