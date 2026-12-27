import { useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { unplacedText } from '../outcome'
import { usePlacePaths } from '../placePaths'
import type { PlanCandidate } from './planModel'
import type { PlanActions } from './usePlanActions'

type Props = { placeId: number; candidates: PlanCandidate[]; actions: PlanActions }

// この部屋に置ける実物（機器とアダプタ）。置いていないものは「置く」、ほかの部屋にあるものは「（部屋の名前）から移す」。
// どちらも、この部屋の真ん中に、向き 0、高さなしで置く（後から図で動かす）
export default function UnplacedList({ placeId, candidates, actions }: Props) {
  const id = useId()
  const paths = usePlacePaths()
  const heading = useRef<HTMLHeadingElement>(null)
  const [error, setError] = useState<string | null>(null)

  const place = async (itemId: number) => {
    setError(null)
    const outcome = await actions.placeItem(itemId)
    // 置いたものは一覧から消えるので、フォーカスを見出しへ移す（押したボタンと一緒に、行き場を失わないように）
    if (outcome.ok) heading.current?.focus()
    else if (!outcome.closed) setError(unplacedText(outcome))
  }

  return (
    <section className="panel-section unplaced-list" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>
        置けるもの
      </h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {candidates.length === 0 ? (
        <>
          <p className="plan-list-empty">置けるものは、ありません</p>
          <p>
            <Link to={paths.diagram(placeId)}>結線図で実物を足す</Link>
          </p>
        </>
      ) : (
        <>
          <p className="field-hint">部屋の真ん中に置きます。置いた後、図で動かしてください</p>
          <ul aria-labelledby={`${id}-title`}>
            {candidates.map((c) => (
              <li key={c.item.id}>
                <span className="unplaced-text">
                  <span id={`${id}-${c.item.id}`} className="unplaced-title">
                    {c.title}
                  </span>
                  <span className="small">{c.roomName === null ? '置いていません' : `${c.roomName}に置いてあります`}</span>
                </span>
                {/* 「置く」と「移す」は、同じ一覧に並ぶので文字のまま。名前には相手を入れる（同じ名前のボタンが並ばないように） */}
                <button
                  type="button"
                  aria-label={c.roomName === null ? `${c.title}を置く` : `${c.title}を${c.roomName}から移す`}
                  aria-disabled={actions.busy}
                  aria-describedby={`${id}-${c.item.id}`}
                  onClick={() => void place(c.item.id)}
                >
                  {c.roomName === null ? '置く' : `${c.roomName}から移す`}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
