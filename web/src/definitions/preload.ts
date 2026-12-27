// 定義のモーダルの中身を、先に読んでおく（内容 → 変更 → 差分と移るとき、読み込みの間を短くする）。
// 「足す」の定義の節を作ったときと、定義のモーダルを開いたときに呼ぶ。2 度目からは、読み込み済みのものを使う。
// 先読みの失敗は捨てる（開くときに、もう一度読み、失敗すれば LoadBoundary が文を出す）
const ignore = () => {}

export function preloadDefinitionModals(): void {
  import('./LoadingModal').catch(ignore)
  import('./DefinitionPage').catch(ignore)
  import('./DefinitionFormPage').catch(ignore)
  import('./MergePage').catch(ignore)
}
