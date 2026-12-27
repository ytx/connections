import { useEffect, useRef, useState } from 'react'
import { isSheet } from './media'

// 図・部屋を切り替えるときに持ち越す、選んでいる実物の id（ページが持つ。図・部屋ごとに編集の部品を作り直すため。
// 線、相手の印、家具は、持ち越さない）
export type SelectionCarry = { get: () => number | null; set: (itemId: number | null) => void }

type Options<S> = {
  // 選んでいるものが、いまの図にあるか（消した・外した後に、無くなったものを指したまま残らないように）
  exists: (selection: S) => boolean
  // 選んでいるものを見分ける文字（変わったときだけ、show を呼ぶ）
  keyOf: (selection: S) => string
  // 選んだものを、「詳細」に出し（たたんであれば開く）、図の中で見えるようにする
  show: (selection: S) => void
  // はじめに選んでおくもの（図・部屋を切り替える前に選んでいた実物）。はじめのものは show を呼ばない（「詳細」へ切り替えない）
  initial?: () => S | null
}

// 図の画面（結線図、配置図）で、選んでいるものと、「詳細」への切り替え、フォーカスの行き先を持つ（設計書 5.12）。
// - 図で選んだもの（setSelection）が変わったら、show を呼ぶ。選択を外しても（null）、タブは変えない。
// - 同じものを押し直したとき（図の onPick）は、pick を呼ぶ（選んでいるものは変わらないので、ここでは気付けない）。
// - 足した・置いたものを選んだとき（choose）は、選んだものの見出し（headingRef）へフォーカスを移す。
// - 一覧の名前から選んだとき（chooseFromList）は、狭い画面では choose と同じ（「詳細」に切り替わり、見出しへ）。
//   広い画面では、フォーカスを行のボタンに残す（一覧が見えたままなので、キーボードで行を順に見ていけるように）。
// - 選んだものの欄が消えたとき（close：外した、消した。clear：Esc。または、選んでいたものが図から無くなった）で、
//   フォーカスが欄（paneRef。PaneFocus で覚える）の中にあったときは、何も選んでいないときの文（emptyRef）へ移す
export function useSelection<S>({ exists, keyOf, show, initial }: Options<S>) {
  const [selection, setSelection] = useState<S | null>(() => initial?.() ?? null)
  const current = selection !== null && exists(selection) ? selection : null
  // フォーカスを移す先（「詳細」の中）
  const headingRef = useRef<HTMLHeadingElement>(null)
  const paneRef = useRef<HTMLElement>(null)
  const emptyRef = useRef<HTMLParagraphElement>(null)
  // 選んだものの欄の中にフォーカスがあるか（欄が消えたときに、フォーカスを移すため。PaneFocus が書く）
  const paneFocusedRef = useRef(false)
  const focusHeading = useRef(false)
  const focusEmpty = useRef(false)

  // 下の effect が読む、いまの値（effect を、選んでいるものの key が変わったときだけ走らせるため）
  const latest = useRef({ current, show })
  useEffect(() => {
    latest.current = { current, show }
  })
  const selectedKey = current === null ? null : keyOf(current)
  // 最後に見た key（はじめの選択は、見せずに覚える。開発時の StrictMode で effect が 2 回走っても、2 回目に見せない）
  const seenKey = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    const { current: now, show: showNow } = latest.current
    const first = seenKey.current === undefined
    if (selectedKey === seenKey.current) return
    seenKey.current = selectedKey
    if (!first && selectedKey !== null && now !== null) showNow(now)
  }, [selectedKey])
  useEffect(() => {
    if (current !== null && focusHeading.current) headingRef.current?.focus()
    focusHeading.current = false
    if (current === null && focusEmpty.current) emptyRef.current?.focus()
    focusEmpty.current = false
  }, [current])

  // 選んでいたものが無くなったら（消した、替えた、ほかの画面で消された）、選択の状態も消す
  // （後で同じ key のものができても、欄が勝手に開かないように）。描く中で消し、フォーカスは effect で移す
  const [dropped, setDropped] = useState(0)
  if (selection !== null && current === null) {
    setSelection(null)
    setDropped((n) => n + 1)
  }
  // 欄の中にあったフォーカスは、何も選んでいないときの文へ（Esc で選ぶのをやめたときと同じ先）
  useEffect(() => {
    if (dropped === 0) return
    const lost = document.activeElement === null || document.activeElement === document.body
    if (paneFocusedRef.current && lost) emptyRef.current?.focus()
    paneFocusedRef.current = false
  }, [dropped])

  return {
    // 選んでいるもの（いまの図にあるものだけ）
    current,
    // 図で選んだもの（React Flow の選択の変化）
    setSelection,
    // 図で箱を押した・タップした（同じものを押し直したときも、「詳細」に出して見せる）
    pick: show,
    // 足した・置いたものを選ぶ。選んだものの見出しへフォーカスを移す
    choose: (s: S) => {
      focusHeading.current = true
      setSelection(s)
      show(s)
    },
    // 一覧の名前から選ぶ。狭い画面では見出しへフォーカスを移し、広い画面では行のボタンに残す
    chooseFromList: (s: S) => {
      focusHeading.current = isSheet()
      setSelection(s)
      show(s)
    },
    // 選んだものの欄を閉じる（外した、消した）。フォーカスが欄の中にあれば、何も選んでいないときの文へ
    close: () => {
      if (paneRef.current?.contains(document.activeElement)) focusEmpty.current = true
      setSelection(null)
    },
    // 選ぶのをやめる（Esc。useEscapeDeselect）。フォーカスは、requestFocusEmpty を呼んだときだけ動かす
    clear: () => setSelection(null),
    // 次に何も選んでいない状態になったら、何も選んでいないときの文へフォーカスを移す
    requestFocusEmpty: () => {
      focusEmpty.current = true
    },
    headingRef,
    paneRef,
    emptyRef,
    paneFocusedRef,
  }
}

export type SelectionState<S> = ReturnType<typeof useSelection<S>>
