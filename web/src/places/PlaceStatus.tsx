import { Link } from 'react-router'
import { messageFor } from '../api/session'

// 場所のページ（結線図、配置図）で共通の表示

// 無い場所、ほかの人の場所、数でない id
export function PlaceNotFound() {
  return (
    <section>
      <h1>場所が見つかりません</h1>
      <p>
        <Link to="/places">場所の一覧へ</Link>
      </p>
    </section>
  )
}

// 場所の内容（graph）を読めなかった。やり直せる（ログインの切れは、ログインの画面に任せるので、呼ぶ側で除く）
export function GraphLoadFailed({ code, onRetry, retrying }: { code: string; onRetry: () => void; retrying: boolean }) {
  return (
    <div role="alert" className="error">
      <p>{messageFor(code)}</p>
      <button type="button" onClick={onRetry} disabled={retrying}>
        やり直す
      </button>
    </div>
  )
}
