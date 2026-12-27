import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { IconCheck } from '../../ui/icons'
import MenuButton from './MenuButton'

// メニューの項目（文と行き先。いま見ているものに current）
export type PickItem = { key: string | number; text: string; to: string; current: boolean }

type Props = {
  // ボタンと一覧の名前（例「部屋を選ぶ」）
  label: string
  // ボタンに見せる文（いま見ているものの名前）
  current: ReactNode
  // ボタンの名前に入れる、いまの値の文（current が文字列でないとき。既定は current）。名前は「label：いまの値」
  currentText?: string
  items: PickItem[]
  // いまの項目の aria-current の値。ページを選ぶメニューは page（既定）、ページの中の見え方を選ぶメニュー（種類で絞る）は true
  currentKind?: 'page' | 'true'
  // 移るときに、履歴を足さない（同じページの見え方を変えるだけのとき）
  replace?: boolean
  // ボタンの見た目の印（絞っている、など）。ボタンの data-active
  active?: boolean
  // ボタンの、いまの名前の前に添えるもの（絞り込みのアイコン）と、外側に足す class
  prefix?: ReactNode
  className?: string
  // ボタンの説明（title。いまの名前を見せないときに）
  title?: string
  // 一覧の最後に、区切り線と、ボタン 1 つ（「結線図を管理…」など）。押すと、メニューを閉じてから onSelect。
  // 項目が 0 個のときは、区切り線を出さず、このボタンだけ
  footer?: { text: string; onSelect: () => void }
}

// 帯の、いま見ているものの中身を選ぶメニュー（結線図の図、配置図の部屋）と、種類で絞るメニュー。
// 閉じているときは、いまの名前を出すボタン。開くと、項目がリンクの並びで出る（いまの項目に aria-current（値は currentKind）と ✓ の印）。
// リンクなので、選べば移る。移ったら閉じる。開閉はアバターのメニューと同じ（MenuButton）
// ボタンの名前は「label：いまの値」（aria-label が見える文を上書きするので、読み上げで、開かなくても、いまの値が分かるように）。
// いまの値が label と同じ（無い部屋を開いている、など）ときは label だけ
// footer のボタンは、リンクの項目と同じく、矢印キーと Tab で移れる（MenuButton が、欄の中のリンクとボタンを並べる）
export default function PickMenu({ label, current, currentText, items, currentKind = 'page', replace = false, active = false, prefix, className, title, footer }: Props) {
  const value = currentText ?? (typeof current === 'string' ? current : '')
  const name = value === '' || value === label ? label : `${label}：${value}`
  return (
    <MenuButton
      className={className ? `pick-menu ${className}` : 'pick-menu'}
      popupClassName="pick-menu-popup"
      buttonLabel={name}
      buttonActive={active}
      buttonTitle={title}
      button={
        <>
          {prefix && <span className="pick-menu-prefix">{prefix}</span>}
          <span className="pick-menu-current">{current}</span>
          {/* 印（色だけでなく形でも分かるように。読み上げには、名前で伝える） */}
          {active && <span className="pick-menu-dot" aria-hidden="true" />}
          <span aria-hidden="true">▾</span>
        </>
      }
    >
      {(close) => (
        <>
          {items.length > 0 && (
            <ul aria-label={label}>
              {items.map((item) => (
                <li key={item.key}>
                  <Link to={item.to} replace={replace} aria-current={item.current ? currentKind : undefined} onClick={close}>
                    {/* いまの項目の印（色と太字だけでなく、形でも。アバターのメニューの配色と同じ ✓）。ほかの項目は、同じ幅の空き */}
                    {item.current ? <IconCheck aria-hidden="true" focusable="false" /> : <span className="pick-menu-icon" aria-hidden="true" />}
                    <span>{item.text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {footer && (
            <>
              {items.length > 0 && <hr className="pick-menu-separator" />}
              <button
                type="button"
                className="pick-menu-footer"
                onClick={() => {
                  close()
                  footer.onSelect()
                }}
              >
                {/* 項目と同じ位置に文字をそろえる空き */}
                <span className="pick-menu-icon" aria-hidden="true" />
                <span>{footer.text}</span>
              </button>
            </>
          )}
        </>
      )}
    </MenuButton>
  )
}
