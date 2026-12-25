import { Link } from 'react-router'
import MenuButton from './MenuButton'

// メニューの項目（文と行き先。いま見ているものに current）
export type PickItem = { key: string | number; text: string; to: string; current: boolean }

type Props = {
  // ボタンと一覧の名前（例「部屋を選ぶ」）
  label: string
  // ボタンに見せる文（いま見ているものの名前）
  current: string
  items: PickItem[]
}

// 帯の、いま見ているものの中身を選ぶメニュー（配置図の部屋。Task 5 で結線図の図も）。
// 閉じているときは、いまの名前を出すボタン。開くと、項目がリンクの並びで出る（いまの項目に aria-current="page"）。
// リンクなので、選べば移る。移ったら閉じる。開閉は全体のメニューと同じ（MenuButton）
export default function PickMenu({ label, current, items }: Props) {
  return (
    <MenuButton
      className="pick-menu"
      popupClassName="pick-menu-popup"
      buttonLabel={label}
      haspopup
      button={
        <>
          <span className="pick-menu-current">{current}</span>
          <span aria-hidden="true">▾</span>
        </>
      }
    >
      {(close) => (
        <ul aria-label={label}>
          {items.map((item) => (
            <li key={item.key}>
              <Link to={item.to} aria-current={item.current ? 'page' : undefined} onClick={close}>
                {item.text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </MenuButton>
  )
}
