// 読み込み直し・タブを閉じるときと同じく、取り消せる beforeunload を window に送る。
// 取り消された（ブラウザの確かめを求めた）なら真
export function unloadPrevented(): boolean {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}
