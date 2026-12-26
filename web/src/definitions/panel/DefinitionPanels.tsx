import { useEffect, useRef, useState } from 'react'
import PanelFold from '../../places/workspace/PanelFold'
import { preloadDefinitionModals } from '../preload'
import CatalogSection from './CatalogSection'
import DefinitionsSection, { type PlaceProps } from './DefinitionsSection'

// 左のパネルの「足す」のタブの、定義の 2 つの節（結線図と配置図で同じ）：「定義から置く」（最初は開いている）と
// 「探して取り込む」（最初は閉じている）。開け閉めの状態は、ここに持つ（タブを切り替えても保つ）
export default function DefinitionPanels(props: PlaceProps) {
  const [mineOpen, setMineOpen] = useState(true)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const catalogButton = useRef<HTMLButtonElement>(null)
  // 定義のモーダルを最初に開くときに、中身を待たないよう、先に読んでおく
  useEffect(() => preloadDefinitionModals(), [])
  // 定義が 0 件のときの案内から：「探して取り込む」を開いて、その見出しへ焦点
  const findOthers = () => {
    setCatalogOpen(true)
    catalogButton.current?.focus()
  }
  return (
    <>
      <PanelFold title="定義から置く" open={mineOpen} onOpenChange={setMineOpen}>
        <DefinitionsSection {...props} onFindOthers={findOthers} />
      </PanelFold>
      <PanelFold title="探して取り込む" open={catalogOpen} onOpenChange={setCatalogOpen} buttonRef={catalogButton}>
        <CatalogSection />
      </PanelFold>
    </>
  )
}
