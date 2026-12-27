import { Link, Navigate } from 'react-router'
import { messageFor } from '../api/session'
import { wasDeletedHere } from '../app/lastOpened'

// 場所のページ（結線図、配置図）で共通の表示

// 無い場所、ほかの人の場所、数でない id。
// この画面で自分が消した場所（「戻る」で着いた）なら、出さずに、入口（最後の図、無ければいちばん新しい場所）へ置き換えで送る
export function PlaceNotFound({ placeId }: { placeId: number | null }) {
  if (placeId !== null && wasDeletedHere(placeId)) return <Navigate to="/" replace />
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
