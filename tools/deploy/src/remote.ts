import { Readable, Writable } from 'node:stream';
import { Client, FTPError } from 'basic-ftp';

export interface Remote {
  read(path: string): Promise<Buffer | null>;     // なければ null
  write(path: string, data: Buffer): Promise<void>; // 親のフォルダは自動で作る
  remove(path: string): Promise<void>;            // なくてもエラーにしない
  chmod(path: string, mode: string): Promise<void>; // SITE CHMOD。失敗は例外（mode は 8 進数 3〜4 桁）
  close(): Promise<void>;
}

// baseDir からの相対パスとして安全か。'..'、絶対パス、空、バックスラッシュ、NUL、'./' で始まるもの、
// 空の部分（//）、末尾の /、制御文字（CR/LF を含む。FTP のコマンドに別の行を混ぜられる）は安全でない
export function isSafeRelPath(p: string): boolean {
  if (typeof p !== 'string' || p === '') return false;
  if (/[\x00-\x1f\x7f]/.test(p)) return false;
  if (p.startsWith('/') || p.endsWith('/') || p.includes('\\') || p.includes('\0')) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

function assertSafe(p: string): void {
  if (!isSafeRelPath(p)) throw new Error('送り先の外を指す、または不正なパスは使えない');
}

export async function connectFtps(o: {
  host: string; user: string; password: string; baseDir: string; secure: boolean; port?: number;
  // 結合テスト専用。true のときだけ、baseDir '.'（ログイン直後のフォルダ）を許す。cli.ts は設定しない
  allowLoginRoot?: boolean;
}): Promise<Remote> {
  const loginRoot = o.allowLoginRoot === true && o.baseDir === '.';
  if (!loginRoot) assertSafe(o.baseDir);   // つなぐ前に検査する（'.' もここで拒否）
  const client = new Client(30_000);
  try {
    await client.access({ host: o.host, port: o.port ?? 21, user: o.user, password: o.password, secure: o.secure });
    // 検査済みのフォルダへ移る。'.'（ログイン直後のフォルダ）は allowLoginRoot のときだけ
    if (!loginRoot) await client.cd(o.baseDir);
  } catch (e) {
    client.close();
    throw e;
  }
  // 以降、毎回ここへ戻ってから、相対パスだけを使う
  const home = await client.pwd();
  const backHome = () => client.cd(home);

  const notFound = (e: unknown) => e instanceof FTPError && e.code === 550;

  const impl: Remote = {
    async read(path) {
      assertSafe(path);
      await backHome();
      const slash = path.lastIndexOf('/');
      const dir = slash < 0 ? '.' : path.slice(0, slash);
      const name = path.slice(slash + 1);
      // 「ない」と「読めなかった」を分ける。親の一覧にあるときだけ取りに行き、取れなければエラーにする
      let listing;
      try {
        listing = await client.list(dir);
      } catch (e) {
        if (notFound(e)) return null;   // 親のフォルダがない
        throw e;
      }
      if (!listing.some((f) => f.name === name)) return null;
      const chunks: Buffer[] = [];
      const sink = new Writable({ write(c: Buffer, _enc, cb) { chunks.push(c); cb(); } });
      await client.downloadTo(sink, path);
      return Buffer.concat(chunks);
    },
    async write(path, data) {
      assertSafe(path);
      await backHome();
      const slash = path.lastIndexOf('/');
      if (slash >= 0) await client.ensureDir(path.slice(0, slash));
      await client.uploadFrom(Readable.from([data]), path.slice(slash + 1));
      await backHome();
    },
    async remove(path) {
      assertSafe(path);
      await backHome();
      // 親の一覧で、あるかどうかを先に確かめる。ないなら何もしない。あるなら消し、エラーはすべて投げる
      // （550 だけを握りつぶすと、「ない」と「権限がない」を区別できない）
      const slash = path.lastIndexOf('/');
      const dir = slash < 0 ? '.' : path.slice(0, slash);
      let listing;
      try {
        listing = await client.list(dir);
      } catch (e) {
        if (notFound(e)) return;   // 親のフォルダがない
        throw e;
      }
      if (!listing.some((f) => f.name === path.slice(slash + 1))) return;
      await client.remove(path);
    },
    async chmod(path, mode) {
      assertSafe(path);
      if (!/^[0-7]{3,4}$/.test(mode)) throw new Error('chmod の権限は 8 進数の 3〜4 桁で指定する');
      await backHome();
      await client.send(`SITE CHMOD ${mode} ${path}`);
    },
    async close() {
      client.close();
    },
  };

  // pwd が返す絶対パスにはアカウントの識別子が入りうるので、エラーのメッセージの中のそれを置き換える
  const hide = (e: unknown): never => {
    if (e instanceof Error && home.length > 1) {
      const err = new Error(e.message.split(home).join('<base>'));
      if ('code' in e) (err as Error & { code?: unknown }).code = (e as { code?: unknown }).code;
      throw err;
    }
    throw e;
  };
  return {
    read: (p) => impl.read(p).catch(hide),
    write: (p, d) => impl.write(p, d).catch(hide),
    remove: (p) => impl.remove(p).catch(hide),
    chmod: (p, m) => impl.chmod(p, m).catch(hide),
    close: () => impl.close(),
  };
}
