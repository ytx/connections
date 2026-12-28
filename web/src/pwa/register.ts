import { createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { getCachedAt, subscribeCachedAt } from '../api/offline'
import OfflineBand from './OfflineBand'
import UpdateBand from './UpdateBand'

// Service Worker の登録（設計書 5.19）。main.tsx が、本番のビルドでだけ、後から読み込む。
// 新しい版が待っていると分かったら、body の最後に置き場を作り、帯（UpdateBand）を描く。
// 新しい版は、利用者が「読み込み直す」を押すまで有効にしない（自動では読み込み直さない）。
// 通信がない（端末の控えを使っている）ときの帯（OfflineBand）も、同じ置き場に描く

let root: Root | null = null

// 帯の置き場。body の最後に 1 つだけ作る（新しい版の帯と、通信なしの帯）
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
// 登録（onRegisteredSW で受け取る）。新しい版を探す（update）のと、待っている版（waiting）を見るのに使う
let registration: ServiceWorkerRegistration | undefined

// 「読み込み直す」。押したら、必ず新しい版の画面になるようにする
async function reloadToNewVersion() {
  pressed = true
  const reg = registration ?? (await navigator.serviceWorker.getRegistration())
  const waiting = reg?.waiting
  // 待っている版が無い: ほかのタブで押されて、入れ替えはもう済んでいる。読み込み直せば新しい版になる
  if (!waiting) {
    location.reload()
    return
  }
  if (!navigator.serviceWorker.controller) {
    // 受け持たれていないタブには、受け持ちの替わり（onNeedReload）が来ない。待っていた版が有効になったら読み込み直す
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') location.reload()
    })
  }
  // 待っている新しい版に「入れ替える」を知らせる（sw.ts の SKIP_WAITING）。受け持たれているタブは onNeedReload で読み込み直す
  void updateSW()
}

// 新しい版が待っているか（帯を出すか）
let needRefresh = false

// 置き場に、帯を並べて描く。通信なしの帯は、控えを使っていないときは何も描かない（OfflineBand が見る）
function renderBands() {
  slotRoot().render(
    createElement(Fragment, null, createElement(OfflineBand), needRefresh && createElement(UpdateBand, { onReload: () => void reloadToNewVersion() })),
  )
}

// 控えを使い始めたら、置き場を作って描く（作った後は、OfflineBand が自分で出し入れする）
function onCachedAt() {
  if (!root && getCachedAt() !== null) renderBands()
}
subscribeCachedAt(onCachedAt)
onCachedAt()

const updateSW = registerSW({
  onNeedRefresh() {
    needRefresh = true
    renderBands()
  },
  // 新しい版がページを受け持ったとき。既定はページの読み込み直しなので、押したタブだけにする
  onNeedReload() {
    if (pressed) location.reload()
  },
  onRegisteredSW(_swUrl, reg) {
    registration = reg
    // 画面が前に戻った（見える状態になった）ときに、新しい版を探す。開いたままのタブでも、帯が出るように。
    // 通信が無いときなどの失敗は、次に戻ったときにまた探すので、何も出さない
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration?.update().catch(() => {})
    })
  },
})
