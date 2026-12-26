import { useState } from 'react'
import type { User } from '../api/session'

// 丸の中に出す頭の 1 文字（前後の空白を除いた名前、無ければメールアドレス、どちらも無ければ「?」）。サロゲートペアの文字を割らない
const initialOf = (user: User) => Array.from(user.name.trim() || user.email.trim())[0] ?? '?'

// アバター。写真は https:// のときだけ（読めなければ、頭の 1 文字の丸に替える）。読み上げの名前は持ち主が持つので、ここは飾り。
// アバターのメニュー（入口。32 px）と、設定のモーダル（48 px）で使う
export default function Avatar({ user, large = false }: { user: User; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const picture = user.picture_url?.startsWith('https://') ? user.picture_url : null
  const size = large ? 48 : 32
  const big = large ? ' avatar-large' : ''
  if (picture && !failed) {
    return (
      <img className={`avatar-picture${big}`} src={picture} alt="" referrerPolicy="no-referrer" width={size} height={size} onError={() => setFailed(true)} />
    )
  }
  return (
    <span className={`avatar-initial${big}`} aria-hidden="true">
      {initialOf(user)}
    </span>
  )
}
