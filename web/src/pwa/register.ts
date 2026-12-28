import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import UpdateBand from './UpdateBand'

// Service Worker の登録（設計書 5.19）。main.tsx が、本番のビルドでだけ、後から読み込む。
// 新しい版が待っていると分かったら、body の最後に置き場を作り、帯（UpdateBand）を描く。
// 新しい版は、利用者が「読み込み直す」を押すまで有効にしない（自動では読み込み直さない）

let root: Root | null = null

// 帯の置き場。body の最後に 1 つだけ作る（Task 7 の通信なしの帯も、ここに描く）
function slotRoot(): Root {
  if (root) return root
  const el = document.createElement('div')
  el.setAttribute('data-pwa-slot', '')
  document.body.append(el)
  root = createRoot(el)
  return root
}

// このタブで「読み込み直す」を押したか。ほかのタブで押されて入れ替わったときは、このタブを読み込み直さない
let pressed = false

const updateSW = registerSW({
  onNeedRefresh() {
    slotRoot().render(
      createElement(UpdateBand, {
        onReload: () => {
          pressed = true
          // 待っている新しい版に「入れ替える」を知らせる（sw.ts の SKIP_WAITING）
          void updateSW()
        },
      }),
    )
  },
  // 新しい版がページを受け持ったとき。既定はページの読み込み直しなので、押したタブだけにする
  onNeedReload() {
    if (pressed) location.reload()
  },
})
