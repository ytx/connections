import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { isClosing, OPENED, PARAM, parseModal, urlOf, type ModalExtra, type ModalState } from './useModal'

// モーダルの上にモーダルを積む（stack）ことと、その印と覚え。
// 使う側（ModalLink の stack、定義のモーダル、「定義」のモーダル）は、どれも後から読み込む塊にあるので、useModal から分ける
// （最初に読み込む JavaScript を小さくする。入口の側（AppShell、MainMenu、routes、App）は、ここを読み込まない）

// stack で、ほかのモーダルの上に積んだ履歴の印（location.state）。閉じると、下のモーダルへ戻る
const STACKED = 'cxStacked'

// 最後に stack で積んだときの、下の履歴の項目の key（下のモーダルが、無くなるときに、積んだためか（戻ってくるか）を知るため）
let stackedFrom: string | null = null

export function lastStackedFrom(): string | null {
  return stackedFrom
}

// いまのモーダルが、ほかのモーダルの上に積んで開いたもの（stack）か。swap で移っても、印は残る
export function isStacked(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[STACKED] === true
}

// いまのモーダルの上に、次のモーダルを積む関数を返す（履歴を 1 つ足す）。閉じる・ブラウザの「戻る」で、いまのモーダルへ戻る
// （「定義」のモーダルの行から、定義のモーダルを開くとき）。1 度に描くモーダルは 1 つなので、下のモーダルは、戻ったときに作り直す。
// モーダルが閉じているときは、useModal の open と同じ。close・leaveTo を送った後、移り終わる前は無視する
export function useModalStack() {
  const location = useLocation()
  const navigate = useNavigate()
  return useCallback(
    (m: ModalState, extra?: ModalExtra) => {
      if (isClosing(location)) return
      const current = parseModal(new URLSearchParams(location.search).get(PARAM))
      stackedFrom = current ? location.key : null
      void navigate(urlOf(location, m, extra), { state: current ? { [OPENED]: true, [STACKED]: true } : { [OPENED]: true } })
    },
    [navigate, location],
  )
}
