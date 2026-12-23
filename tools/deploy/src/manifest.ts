import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Manifest = { version: 1; files: Record<string, string> };  // 相対パス → sha256
export type SyncPlan = { upload: string[]; remove: string[] };

async function walk(root: string, rel: string, out: string[]): Promise<void> {
  const entries = await readdir(join(root, rel), { withFileTypes: true });
  for (const e of entries) {
    const r = rel === '' ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory()) await walk(root, r, out);
    else if (e.isFile()) out.push(r);
    else throw new Error(`通常のファイルでもフォルダでもないものがある: ${r}`);   // シンボリックリンクなど
  }
}

export async function buildManifest(distDir: string): Promise<Manifest> {
  const paths: string[] = [];
  await walk(distDir, '', paths);
  paths.sort();
  const files: Record<string, string> = {};
  for (const p of paths) {
    files[p] = createHash('sha256').update(await readFile(join(distDir, p))).digest('hex');
  }
  return { version: 1, files };
}

export function planSync(prev: Manifest | null, next: Manifest): SyncPlan {
  const before = prev?.files ?? {};
  const upload = Object.keys(next.files).filter((p) => before[p] !== next.files[p]).sort();
  const remove = Object.keys(before).filter((p) => !(p in next.files)).sort();
  return { upload, remove };
}
