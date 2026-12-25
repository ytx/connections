import { useQueryClient } from '@tanstack/react-query'
import { useId } from 'react'
import { useNavigate } from 'react-router'
import { codeOf } from '../../app/queryClient'
import { placeKeys } from '../keys'
import type { GraphDiagram } from '../types'
import ManageList from '../workspace/ManageList'
import NameForm from '../workspace/NameForm'
import { afterDiagramDeleted, afterDiagramSaved, createDiagram, deleteDiagram, renameDiagram } from './diagramApi'
import { usePlacePaths } from '../placePaths'

// サーバの文（Diagrams::TOO_MANY_MESSAGE）
const TOO_MANY_TEXT = '1 つの場所の結線図は 20 枚までです'
const LABELS = { edit: '名前を変える', remove: '結線図を消す', add: '結線図を足す', created: '新しい結線図' }

// 結線図を作る。作ったら、その図へ移る
function CreateDiagramForm({ placeId, onCancel, focusOnOpen }: { placeId: number; onCancel?: () => void; focusOnOpen?: boolean }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const paths = usePlacePaths()
  const save = async ({ name }: { name: string }) => {
    try {
      const diagram = await createDiagram(placeId, name)
      void afterDiagramSaved(client, placeId, diagram)
      navigate(paths.diagram(placeId, diagram.id))
    } catch (e) {
      // 場所が別の画面で消されていたら、取り直す（ページが「場所が見つかりません」を出す）
      if (codeOf(e) === 'NOT_FOUND') void client.invalidateQueries({ queryKey: placeKeys.graph(placeId), exact: true })
      throw e
    }
  }
  return (
    <NameForm nameLabel="結線図の名前" tooManyText={TOO_MANY_TEXT} submitLabel="結線図を作る" save={save} onCancel={onCancel} focusOnOpen={focusOnOpen} />
  )
}

type Props = {
  placeId: number
  diagrams: GraphDiagram[]
  // いまの図（入口や、無い図のときは無し）
  diagram?: GraphDiagram
  // 名前を変える・消すが 404 のとき（図が別の画面で消されていた。useRecheck の道）
  onGone?: () => void
}

// 結線図の、左のパネルの「管理」のタブ。いまの図の名前を変える、消す、図を足す（配置図の「管理」と同じ並びと言い回し。ManageList）。
// 図が無いとき（結線図の入口）と、無い図を開いたときは、図を作るフォーム
export default function DiagramManageTab({ placeId, diagrams, diagram, onGone }: Props) {
  const id = useId()
  const client = useQueryClient()
  const navigate = useNavigate()
  const paths = usePlacePaths()
  if (!diagram || !onGone) {
    return (
      <section className="panel-section" aria-labelledby={id}>
        <h2 id={id}>結線図を作る</h2>
        <p>結線図は、1 つの場所に何枚でも作れます（20 枚まで）。机のまわり、テレビのまわり、のように分けて描けます</p>
        <CreateDiagramForm placeId={placeId} />
      </section>
    )
  }
  const rename = async ({ name }: { name: string }, close: () => void) => {
    try {
      const saved = await renameDiagram(diagram.id, name)
      void afterDiagramSaved(client, placeId, saved)
      close()
    } catch (e) {
      if (codeOf(e) === 'NOT_FOUND') onGone()
      throw e
    }
  }
  return (
    <ManageList
      title={diagram.name}
      labels={LABELS}
      confirmText="結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）"
      remove={() => deleteDiagram(diagram.id)}
      onRemoved={() => {
        const rest = diagrams.filter((d) => d.id !== diagram.id)
        void afterDiagramDeleted(client, placeId, diagram.id)
        navigate(paths.diagram(placeId, rest[0]?.id))
      }}
      onGone={onGone}
      renderEdit={(close) => (
        <NameForm
          nameLabel="結線図の名前"
          tooManyText={TOO_MANY_TEXT}
          initial={diagram}
          submitLabel="保存する"
          save={(input) => rename(input, close)}
          onCancel={close}
          focusOnOpen
        />
      )}
      renderCreate={(close) => <CreateDiagramForm placeId={placeId} onCancel={close} focusOnOpen />}
    />
  )
}
