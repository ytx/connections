// ?no-inline：小さくても JavaScript に埋め込まず、別のファイル（/assets/ の、名前にハッシュの入る画像）として読み込む
import logoUrl from '../assets/logo.svg?no-inline'
import markUrl from '../assets/mark.svg?no-inline'

// alt は読み上げの名前。既定は「Connections」。隣に名前が読まれる所（ログインの画面など）では ""（飾りの画像）にする
type Props = { size: 'full' | 'mark'; alt?: string }

// アプリのロゴ（設計書 5.14）。full は横長のロゴ（黄色の地に、印と「Connections」）、mark は印だけ（正方形）。
// 大きさ（高さ）は、置く場所の CSS が決める
export default function Logo({ size, alt = 'Connections' }: Props) {
  return size === 'full' ? (
    <img className="logo logo-full" src={logoUrl} alt={alt} width={1600} height={400} />
  ) : (
    <img className="logo logo-mark" src={markUrl} alt={alt} width={1024} height={1024} />
  )
}
