import { useCachedAt } from '../api/offline'
import './pwa.css'

// 取得した時刻（端末の時刻）。読めない値なら null
function fetchedText(iso: string): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}時${String(d.getMinutes()).padStart(2, '0')}分`
}

// 通信がない（端末の控えを使っている）ことを知らせる帯（設計書 5.19）。上の帯の下に出す（pwa.css）。
// 通信が戻る（次の応答が、控えでなくサーバから届く）と消える。閉じるボタンは置かない
export default function OfflineBand() {
  const cachedAt = useCachedAt()
  if (cachedAt === null) return null
  const when = fetchedText(cachedAt)
  return (
    <div role="status" className="pwa-band pwa-band-offline">
      <span className="pwa-band-text">{when ? `通信がありません。${when}に取得した内容です` : '通信がありません。前に取得した内容です'}</span>
    </div>
  )
}
