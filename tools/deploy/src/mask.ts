// 出力に、ホスト名・利用者名・フォルダ名・パスワード・接続先のアドレスが混ざらないようにする

const MIN_LEN = 4;   // 3 文字以下の値は、誤爆するので対象にしない

export function maskSecrets(text: string, secrets: string[]): string {
  const list = [...new Set(secrets)].filter((s) => s.length >= MIN_LEN).sort((a, b) => b.length - a.length);
  let out = text;
  for (const s of list) out = out.split(s).join('***');
  return out
    .replace(/\[[0-9a-f:.]+\](:\d+)?/gi, '***')                       // [IPv6]:port
    .replace(/(?<![0-9a-f:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![0-9a-f:])/gi, '***')   // 括弧なしの IPv6（ポート付きも）
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '***');         // IPv4（ポート付きも）
}

// DEPLOY_DIR（検査の前の値）から、伏せ字にする候補を作る：そのまま、末尾の / を落としたもの、web/ を除いたもの、ドメイン部分
export function deployDirSecrets(dir: string): string[] {
  const trimmed = dir.replace(/\/+$/, '');
  const noWeb = trimmed.replace(/^web\//, '');
  const last = trimmed.split('/').pop() ?? '';
  return [dir, trimmed, noWeb, last];
}

// 出力から隠す値を持つ環境変数の名前（cli.ts が使う）
export const SECRET_ENV = ['FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'DB_HOST', 'DB_USER', 'DB_NAME', 'DB_PASSWORD', 'DEPLOY_TOKEN', 'APP_URL', 'REVIEW_API_KEY'];
