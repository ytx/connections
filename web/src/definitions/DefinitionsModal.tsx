import { useIsMutating } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { lastStackedFrom } from '../app/modalStack'
import { useModal } from '../app/useModal'
import Modal from '../ui/Modal'
import { definitionKeys, type CatalogParams } from './api'
import CatalogSection from './CatalogSection'
import DefinitionsSection, { type MineFilter } from './DefinitionsSection'
import { preloadDefinitionModals } from './preload'

// 絞り込みと探す条件の、覚え。行から定義のモーダルを積んで開いた（このモーダルが無くなる）ときに書き、
// 同じ履歴の項目へ戻ったとき（積んだ定義のモーダルを閉じた・ブラウザの「戻る」）だけ使う（使ったら消す）。
// 閉じた後や、メニューから開き直したときは、はじめから
type Kept = { key: string; mine: MineFilter; catalog: CatalogParams }
let kept: Kept | null = null

const FRESH_MINE: MineFilter = { query: '', kind: '' }
const FRESH_CATALOG: CatalogParams = { q: '', kind: '', page: 1 }

// 「定義」のモーダル（?m=defs。メニュー（☰）の「定義」。設計書 5.17）。開いたときに読み込む（AppShell の lazy）。
// 見出しで 2 つに分ける：「自分の定義」（一覧、絞り込み、公開中の印、「更新があります」、新しく登録する）と、「探して取り込む」（置かずに、取り込むだけ）。
// 行の題名を押すと、定義のモーダルを、このモーダルの上に積んで開く（useModal の stack。履歴を 1 つ足す）。
// 定義のモーダルを閉じる（ブラウザの「戻る」でも）と、このモーダルへ戻る。1 度に描くモーダルは 1 つなので、戻ったときは作り直し、
// 絞り込みと探す条件は、上の覚えから戻す。焦点は、閉じるボタンへ（一覧の読み込みを待たずに、下の欄へ飛ばないように）
export default function DefinitionsModal() {
  const { close } = useModal()
  const { key } = useLocation()
  const mineId = useId()
  const catalogId = useId()
  const [start] = useState(() => (kept?.key === key ? kept : null))
  const [mine, setMine] = useState<MineFilter>(start?.mine ?? FRESH_MINE)
  const [catalog, setCatalog] = useState<CatalogParams>(start?.catalog ?? FRESH_CATALOG)
  const catalogInput = useRef<HTMLInputElement>(null)
  // 取り込みの送信中は閉じない（閉じると、結果を見る所が無くなる）
  const busy = useIsMutating({ mutationKey: definitionKeys.writing }) > 0

  // 積んで無くなるときに、いまの条件を覚える（effect の片付けから読むので、ref に写す）
  const latest = useRef<Kept>({ key, mine, catalog })
  useEffect(() => {
    latest.current = { key, mine, catalog }
  })
  useEffect(() => {
    // 使ったら消す（描く前の初期値では消さない。開発の StrictMode で、初期値が 2 回作られるため）
    kept = null
    return () => {
      kept = lastStackedFrom() === latest.current.key ? latest.current : null
    }
  }, [])
  // 定義のモーダルを最初に開くときに、中身を待たないよう、先に読んでおく
  useEffect(() => preloadDefinitionModals(), [])

  return (
    <Modal title="定義" size="wide" onClose={close} busy={busy} focusField={false}>
      <section className="defs-part" aria-labelledby={mineId}>
        <h3 id={mineId}>自分の定義</h3>
        <DefinitionsSection filter={mine} onFilter={setMine} onFindOthers={() => catalogInput.current?.focus()} />
      </section>
      <section className="defs-part" aria-labelledby={catalogId}>
        <h3 id={catalogId}>探して取り込む</h3>
        <CatalogSection params={catalog} onParams={setCatalog} inputRef={catalogInput} />
      </section>
    </Modal>
  )
}
