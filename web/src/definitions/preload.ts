// 定義のモーダルの中身を、先に読んでおく（内容 → 変更 → 差分と移るとき、読み込みの間を短くする）。
// 「足す」の定義の節を作ったときと、定義のモーダルを開いたときに呼ぶ。2 度目からは、読み込み済みのものを使う
export function preloadDefinitionModals(): void {
  void import('./LoadingModal')
  void import('./DefinitionPage')
  void import('./DefinitionFormPage')
  void import('./MergePage')
}
