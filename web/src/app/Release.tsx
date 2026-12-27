import { useRelease } from './useRelease'

// ログインの画面の下に出す、いま動いている版
export function Release() {
  const release = useRelease()
  return <footer>release: {release ?? '…'}</footer>
}
