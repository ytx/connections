// 送り先のフォルダ名の検査。契約全体で FTP のアカウントがひとつなので、
// ドメイン名の形をしたフォルダ（web/ の下でもよい）以外は受け付けない
export class DeployDirError extends Error {}

const PATTERN = /^(web\/)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// 末尾の / を落とした値を返す。エラーのメッセージには入力値を入れない（出力が記録に残っても困らないように）
export function validateDeployDir(dir: string): string {
  const trimmed = dir.endsWith('/') ? dir.slice(0, -1) : dir;
  if (!PATTERN.test(trimmed)) {
    throw new DeployDirError('DEPLOY_DIR の形が正しくない（例: connections.example.com または web/connections.example.com）');
  }
  return trimmed;
}
