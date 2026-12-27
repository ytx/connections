import { useEffect, useRef, type RefObject } from 'react'
import { useModal } from '../../app/useModal'

// 焦点のある要素が、自分で Esc を扱う所の中か（欄、メニュー、確かめ、自前の一覧）。
// その Esc は、その部品の、いまの動き（やめる、閉じる）だけにする
const EDITING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const POPUP = '[role="dialog"], [role="menu"], [role="listbox"]'

function ownsEscape(el: Element | null): boolean {
  if (el === null || el === document.body) return false
  return el.closest(EDITING) !== null || el.closest(POPUP) !== null
}

// 図の画面（結線図、配置図）で、Esc を押したら、選ぶのをやめる（設計書 5.15。詳細の「選ぶのをやめる」のボタンの代わり）。
// document の keydown を聞く。効くのは、何か選んでいて（active）、ほかの部品が先に扱っていない（defaultPrevented でない）、
// 焦点が欄・メニュー・確かめ・自前の一覧の中でない、モーダルが開いていない、blocked（線を引いている途中など）でないとき。
// やめた後、焦点が詳細（detailRef）の中にあったら、focusEmpty（空の詳細の焦点の置き場へ）。図や一覧にあった焦点は、そのまま
// 効く範囲は、焦点が図・一覧・詳細にあるときに限らず、上の帯や「足す」のタブ、body でも効く（分かりやすさを優先した進行役の決め、2026-12-27）
export function useEscapeDeselect(
  active: boolean,
  deselect: () => void,
  detailRef: RefObject<HTMLElement | null>,
  focusEmpty: () => void,
  blocked?: () => boolean,
): void {
  const modalOpen = useModal().current !== null
  // 聞き手は 1 度だけ付け、いまの値は ref で読む
  const latest = useRef({ active, deselect, focusEmpty, blocked, modalOpen })
  useEffect(() => {
    latest.current = { active, deselect, focusEmpty, blocked, modalOpen }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const now = latest.current
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      if (!now.active || now.modalOpen || now.blocked?.()) return
      const focused = document.activeElement
      if (ownsEscape(focused)) return
      const inDetail = focused !== null && detailRef.current?.contains(focused) === true
      now.deselect()
      if (inDetail) now.focusEmpty()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [detailRef])
}
