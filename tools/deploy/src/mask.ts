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

// ALLOWED_EMAILS から、伏せ字にする候補を作る：値の全体と、カンマで分けた前後の空白なしのそれぞれ（空は除く）
export function allowedEmailsSecrets(list: string): string[] {
  if (list.trim() === '') return [];
  return [list, ...list.split(',').map((e) => e.trim()).filter((e) => e !== '')];
}
