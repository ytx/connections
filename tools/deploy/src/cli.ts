import { chmod, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { renderConfigPhp } from './configPhp.js';
import { deploy, planDeploy } from './deploy.js';
import { validateDeployDir } from './deployDir.js';
import { connectFtps } from './remote.js';

// リポジトリの直下の dist（cli.ts の場所から決める。カレントディレクトリに頼らない）
const DIST = fileURLToPath(new URL('../../../dist', import.meta.url));

function need(names: string[]): Record<string, string> {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length > 0) {
    console.error(`環境変数が足りない: ${missing.join(', ')}`);
    process.exit(2);
  }
  return Object.fromEntries(names.map((n) => [n, process.env[n]!]));
}

// 出力にホスト名・利用者名・フォルダ名・パスワードや、接続先の IP アドレスが混ざらないようにする
function makeMask(secrets: string[]): (s: string) => string {
  const list = secrets.filter((s) => s.length > 0).sort((a, b) => b.length - a.length);
  return (s) => {
    let out = s;
    for (const x of list) out = out.split(x).join('***');
    return out.replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '***').replace(/\[[0-9a-f:]+\](:\d+)?/gi, '***');
  };
}

async function renderConfig(): Promise<void> {
  const e = need(['APP_ENV', 'APP_URL', 'RELEASE', 'DEPLOY_TOKEN', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']);
  if (e.APP_ENV !== 'staging' && e.APP_ENV !== 'production') throw new Error('APP_ENV は staging か production');
  if (!/^\d+$/.test(e.DB_PORT!)) throw new Error('DB_PORT は整数');
  const dir = join(DIST, '_private');
  if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) {
    throw new Error('dist/_private/ がない。先に scripts/build-dist.sh を実行する');
  }
  const php = renderConfigPhp({
    env: e.APP_ENV, appUrl: e.APP_URL!, release: e.RELEASE!, deployToken: e.DEPLOY_TOKEN!,
    db: { host: e.DB_HOST!, port: Number(e.DB_PORT), name: e.DB_NAME!, user: e.DB_USER!, password: e.DB_PASSWORD! },
  });
  const file = join(dir, 'config.php');
  await writeFile(file, php, { mode: 0o600 });
  await chmod(file, 0o600);   // 既にあったファイルでも 600 にする
  console.log('dist/_private/config.php を書いた');
}

async function remoteDeploy(dryRun: boolean): Promise<void> {
  const e = need(['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'DEPLOY_DIR']);
  const mask = makeMask([e.FTP_HOST!, e.FTP_USER!, e.FTP_PASSWORD!, e.DEPLOY_DIR!]);
  try {
    const baseDir = validateDeployDir(e.DEPLOY_DIR!);
    const remote = await connectFtps({ host: e.FTP_HOST!, user: e.FTP_USER!, password: e.FTP_PASSWORD!, baseDir, secure: true });
    try {
      if (dryRun) {
        const { plan } = await planDeploy({ distDir: DIST, remote });
        console.log(`送る ${plan.upload.length} 件、消す ${plan.remove.length} 件（dry-run: 何も変えていない）`);
      } else {
        await deploy({ distDir: DIST, remote, log: (l) => console.log(mask(l)) });
        console.log('完了');
      }
    } finally {
      await remote.close();
    }
  } catch (err) {
    console.error(mask(err instanceof Error ? err.message : String(err)));
    process.exit(1);
  }
}

const cmd = process.argv[2];
try {
  if (cmd === 'render-config') await renderConfig();
  else if (cmd === 'deploy') await remoteDeploy(false);
  else if (cmd === 'dry-run') await remoteDeploy(true);
  else { console.error('使い方: cli.ts render-config | deploy | dry-run'); process.exit(2); }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));   // render-config のエラー（接続情報を含まない）
  process.exit(1);
}
