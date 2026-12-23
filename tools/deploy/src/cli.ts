import { chmod, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { renderConfigPhp } from './configPhp.js';
import { deploy, planDeploy } from './deploy.js';
import { validateDeployDir } from './deployDir.js';
import { allowedEmailsSecrets, deployDirSecrets, maskSecrets } from './mask.js';
import { connectFtps } from './remote.js';
import { resolveSecure } from './secureMode.js';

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

// 出力は、必ず伏せ字を通す。環境変数の秘密の値と、DEPLOY_DIR から作った候補が対象
const SECRET_ENV = ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'DB_HOST', 'DB_USER', 'DB_NAME', 'DB_PASSWORD', 'DEPLOY_TOKEN', 'APP_URL', 'GOOGLE_CLIENT_ID'];
const secrets: string[] = [
  ...SECRET_ENV.map((n) => process.env[n] ?? ''),
  ...deployDirSecrets(process.env.DEPLOY_DIR ?? ''),
  ...allowedEmailsSecrets(process.env.ALLOWED_EMAILS ?? ''),
];
const mask = (s: string) => maskSecrets(s, secrets);
function fail(err: unknown): never {
  console.error(mask(err instanceof Error ? err.message : String(err)));   // メッセージだけ（スタックは出さない）
  process.exit(1);
}
process.on('unhandledRejection', fail);
process.on('uncaughtException', fail);

async function renderConfig(): Promise<void> {
  const e = need(['APP_ENV', 'APP_URL', 'RELEASE', 'DEPLOY_TOKEN', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'GOOGLE_CLIENT_ID']);
  if (e.APP_ENV !== 'staging' && e.APP_ENV !== 'production') throw new Error('APP_ENV は staging か production');
  if (!/^\d+$/.test(e.DB_PORT!)) throw new Error('DB_PORT は整数');
  const dir = join(DIST, '_private');
  if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) {
    throw new Error('dist/_private/ がない。先に scripts/build-dist.sh を実行する');
  }
  const php = renderConfigPhp({
    env: e.APP_ENV, appUrl: e.APP_URL!, release: e.RELEASE!, deployToken: e.DEPLOY_TOKEN!,
    db: { host: e.DB_HOST!, port: Number(e.DB_PORT), name: e.DB_NAME!, user: e.DB_USER!, password: e.DB_PASSWORD! },
    googleClientId: e.GOOGLE_CLIENT_ID!, allowedEmails: process.env.ALLOWED_EMAILS ?? '',
  });
  const file = join(dir, 'config.php');
  await writeFile(file, php, { mode: 0o600 });
  await chmod(file, 0o600);   // 既にあったファイルでも 600 にする
  console.log('dist/_private/config.php を書いた');
}

async function remoteDeploy(dryRun: boolean): Promise<void> {
  const e = need(['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'DEPLOY_DIR']);
  try {
    const baseDir = validateDeployDir(e.DEPLOY_DIR!);
    secrets.push(baseDir, ...deployDirSecrets(baseDir));
    const secure = resolveSecure({ FTP_INSECURE: process.env.FTP_INSECURE, APP_URL: process.env.APP_URL });
    const portText = process.env.FTP_PORT ?? '21';
    if (!/^\d{1,5}$/.test(portText)) throw new Error('FTP_PORT は整数');
    const remote = await connectFtps({ host: e.FTP_HOST!, user: e.FTP_USER!, password: e.FTP_PASSWORD!, baseDir, secure, port: Number(portText) });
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
    fail(err);
  }
}

const cmd = process.argv[2];
try {
  if (cmd === 'render-config') await renderConfig();
  else if (cmd === 'deploy') await remoteDeploy(false);
  else if (cmd === 'dry-run') await remoteDeploy(true);
  else { console.error('使い方: cli.ts render-config | deploy | dry-run'); process.exit(2); }
} catch (err) {
  fail(err);
}
