// FTPS を使うかどうかの判定。手元の稽古（localhost の FTP サーバ）のときだけ、FTPS を外せる。
// FTP_INSECURE が定義されていれば（空文字を含む）、FTP_INSECURE=1 かつ APP_URL が http://localhost のとき以外はエラー。
// APP_URL は URL として解釈する（http://localhost.evil.example や http://localhost:1@evil.example を通さない）
export function resolveSecure(env: { FTP_INSECURE?: string; APP_URL?: string }): boolean {
  if (env.FTP_INSECURE === undefined) return true;
  let ok = false;
  if (env.FTP_INSECURE === '1') {
    try {
      const u = new URL(env.APP_URL ?? '');
      ok = u.protocol === 'http:' && u.hostname === 'localhost' && u.username === '' && u.password === '';
    } catch {
      ok = false;
    }
  }
  if (!ok) throw new Error('FTP_INSECURE は、FTP_INSECURE=1 かつ APP_URL が http://localhost のときだけ使える');
  return false;
}
