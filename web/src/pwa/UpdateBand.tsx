import './pwa.css'

type Props = {
  // 「読み込み直す」を押したとき（待っている新しい版に入れ替えて、読み込み直す）
  onReload: () => void
}

// 新しい版があることを知らせる帯（設計書 5.19）。押すまでは、いまの版のまま（入力の途中の内容を消さない）。
// 閉じるボタンは置かない。画面の下に出し、下の帯があれば、その上に出す（pwa.css）
export default function UpdateBand({ onReload }: Props) {
  return (
    <div role="status" className="pwa-band">
      <span className="pwa-band-text">新しい版があります</span>
      <button type="button" className="primary" onClick={onReload}>
        読み込み直す
      </button>
    </div>
  )
}
