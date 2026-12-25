import type { ReactNode } from 'react'
import { Link } from 'react-router'
import MenuButton from './MenuButton'

// メニューの項目（文と行き先。いま見ているものに current）
export type PickItem = { key: string | number; text: string; to: string; current: boolean }

type Props = {
  // ボタンと一覧の名前（例「部屋を選ぶ」）
  label: string
  // ボタンに見せる文（いま見ているものの名前）
  current: ReactNode
  items: PickItem[]
  // いまの項目の aria-current の値。ページを選ぶメニューは page（既定）、ページの中の見え方を選ぶメニュー（種類で絞る）は true
  currentKind?: 'page' | 'true'
  // 移るときに、履歴を足さない（同じページの見え方を変えるだけのとき）
  replace?: boolean
  // ボタンの見た目の印（絞っている、など）。ボタンの data-active
  active?: boolean
  // ボタンの、いまの名前の前に添える文（「絞る」）と、外側に足す class
  prefix?: string
  className?: string
}

// 帯の、いま見ているものの中身を選ぶメニュー（結線図の図、配置図の部屋）と、種類で絞るメニュー。
// 閉じているときは、いまの名前を出すボタン。開くと、項目がリンクの並びで出る（いまの項目に aria-current。値は currentKind）。
// リンクなので、選べば移る。移ったら閉じる。開閉は全体のメニューと同じ（MenuButton）
export default function PickMenu({ label, current, items, currentKind = 'page', replace = false, active = false, prefix, className }: Props) {
  return (
    <MenuButton
      className={className ? `pick-menu ${className}` : 'pick-menu'}
      popupClassName="pick-menu-popup"
      buttonLabel={label}
      haspopup
      buttonActive={active}
      button={
        <>
          {prefix && <span className="pick-menu-prefix">{prefix}</span>}
          <span className="pick-menu-current">{current}</span>
          <span aria-hidden="true">▾</span>
        </>
      }
    >
      {(close) => (
        <ul aria-label={label}>
          {items.map((item) => (
            <li key={item.key}>
              <Link to={item.to} replace={replace} aria-current={item.current ? currentKind : undefined} onClick={close}>
                {item.text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </MenuButton>
  )
}
