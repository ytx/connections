// FTPS を使うかどうかの判定。手元の稽古（localhost の FTP サーバ）のときだけ、FTPS を外せる。
// 外せるのは、FTP_INSECURE=1 かつ APP_URL が http://localhost で始まるとき。
// http://localhost の次は、':'、'/'、文字列の終わりのどれか（http://localhost.evil.example を通さない）
export function resolveSecure(env: { FTP_INSECURE?: string; APP_URL?: string }): boolean {
  if (env.FTP_INSECURE === undefined || env.FTP_INSECURE === '') return true;
  const url = env.APP_URL ?? '';
  if (env.FTP_INSECURE === '1' && /^http:\/\/localhost(?:[:/]|$)/.test(url)) return false;
  throw new Error('FTP_INSECURE は、FTP_INSECURE=1 かつ APP_URL が http://localhost のときだけ使える');
}
