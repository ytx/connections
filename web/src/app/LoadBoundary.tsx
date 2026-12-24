import { Component, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  // 失敗したときの文（取得の失敗にも、描画の誤りにも当たる言い方にする）
  message: string
  // 「読み込み直す」の動き（テスト用。既定はページの読み込み直し）
  onReload?: () => void
}

// 後から読み込むページ（React.lazy）の、取得や描画の失敗を受け止める。
// オフラインのときや、デプロイで古い分のファイルが消えた後に、前から開いていたタブで開くと、取得が失敗する。
// 受け止めないと、画面全体（ナビを含む）が外れる。React.lazy は失敗を覚えているので、やり直しはページの読み込み直し
export default class LoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const reload = this.props.onReload ?? (() => window.location.reload())
    return (
      <div role="alert" className="error">
        <p>{this.props.message}</p>
        <button type="button" onClick={reload}>
          読み込み直す
        </button>
      </div>
    )
  }
}
