import { useId, type ReactNode } from 'react'
import type { ItemLink } from '../links'

type Props = {
  links: ItemLink[]
  // 結線の無い端子の数（0 のときは出さない）
  free: number
  // 行に添える文（結線図の「（この図に無い）」など）。null なら添えない
  note?: (link: ItemLink) => string | null
  // 行の下に足す中身（配置図の距離と、足りないときの警告）
  extra?: (link: ItemLink) => ReactNode
  // 行を押したとき（無ければ、どの行もボタンにしない）
  onPick?: (link: ItemLink) => void
  // ボタンにする行か（無ければ、すべての行。種類で絞って見えていない線は、偽）
  canPick?: (link: ItemLink) => boolean
}

// 実物の詳細の「つながり」（設計書 5.15）。端子ごとに「端子 → 相手の実物 — 相手の端子」と、ケーブル、添え書き、警告。
// 一覧に結線の行が無くても、キーボードで結線に届く道（行のボタンで、その線や印を選ぶ）。
// 文は切らずに折り返す（幅 240 px でも読める）
export default function LinkList({ links, free, note, extra, onPick, canPick }: Props) {
  const id = useId()
  return (
    <section className="link-list" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>つながり</h3>
      {links.length === 0 ? (
        <p className="small">つながっていません</p>
      ) : (
        <ul className="list-rows link-rows">
          {links.map((link) => {
            const text = `${link.portLabel} → ${link.other.title} — ${link.other.portLabel}`
            const added = note?.(link) ?? null
            const more = extra?.(link)
            const body = (
              <span className="list-text link-text" id={`${id}-${link.key}-${link.portId}`}>
                <span className="link-main">{text}</span>
                {link.cable && <span className="small">ケーブル: {link.cable.label}</span>}
                {added !== null && <span className="small">{added}</span>}
                {link.warnings.map((w) => (
                  <span key={w} className="line-warning">
                    <span aria-hidden="true">⚠ </span>
                    {w}
                  </span>
                ))}
                {more}
              </span>
            )
            const pickable = onPick !== undefined && (canPick?.(link) ?? true)
            return (
              <li key={`${link.key}-${link.portId}`}>
                {pickable ? (
                  // 読み上げの名前は「端子のつながりを選ぶ: 相手」。行の文の全体は説明に
                  <button
                    type="button"
                    className="list-select"
                    aria-label={`${link.portLabel}のつながりを選ぶ: ${link.other.title}`}
                    aria-describedby={`${id}-${link.key}-${link.portId}`}
                    onClick={() => onPick(link)}
                  >
                    {body}
                  </button>
                ) : (
                  body
                )}
              </li>
            )
          })}
        </ul>
      )}
      {free > 0 && <p className="small">空き {free}</p>}
    </section>
  )
}
