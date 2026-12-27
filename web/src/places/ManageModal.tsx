import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { useModal } from '../app/useModal'
import IconButton from '../ui/IconButton'
import { IconCheck, IconDelete, IconEdit } from '../ui/icons'
import Modal from '../ui/Modal'
import { useRequestClose } from '../ui/modalClose'
import { afterRoomDeleted, afterRoomSaved, createRoom, deleteRoom, getGraph, placeKeys, updateRoom } from './api'
import { afterDiagramDeleted, afterDiagramSaved, createDiagram, deleteDiagram, renameDiagram } from './diagram/diagramApi'
import { usePlacePaths } from './placePaths'
import RoomForm from './plan/RoomForm'
import type { Graph, GraphDiagram, Room } from './types'
import NameForm, { type NameInput } from './workspace/NameForm'

type View = 'diagram' | 'plan'

// 書き込み（作る、変える、消す）の印。どれかを送っている間は、モーダルを閉じない・ほかの操作をしない
const editKey = ['manage', 'edit'] as const

// 結線図と部屋で違う文（消す前の確かめの文は、これまでの「管理」のタブと同じ）
const TEXTS = {
  diagram: {
    title: '結線図を管理',
    list: '結線図の一覧',
    current: 'いまの結線図',
    edit: (name: string) => `${name}の名前を変える`,
    nameLabel: '結線図の名前',
    tooMany: '1 つの場所の結線図は 20 枚までです',
    confirm: '結線図を消しても、実物と結線は消えません（ほかの図と配置図に残ります）',
    newHeading: '新しい結線図',
    create: '結線図を作る',
    gone: 'その結線図は見つかりません。ほかの画面で消された可能性があります',
  },
  plan: {
    title: '部屋を管理',
    list: '部屋の一覧',
    current: 'いまの部屋',
    edit: (name: string) => `${name}の名前と大きさを変える`,
    nameLabel: '部屋の名前',
    tooMany: '部屋は 20 個までです',
    confirm: '部屋を消すと、家具も消えます。置いてある実物は、置いていない状態に戻ります（実物と結線は残ります）',
    newHeading: '新しい部屋',
    create: '部屋を作る',
    gone: 'その部屋は見つかりません。ほかの画面で消された可能性があります',
  },
} as const

// 一覧の 1 行の中身（結線図は名前だけ。部屋は大きさも）
type Entry = { id: number; name: string; room?: Room }

function entriesOf(graph: Graph | undefined, view: View): Entry[] | undefined {
  if (!graph) return undefined
  return view === 'diagram' ? graph.diagrams.map((d) => ({ id: d.id, name: d.name })) : graph.rooms.map((r) => ({ id: r.id, name: r.name, room: r }))
}

// 送信中のボタン（aria-disabled。焦点は残る）
const lockedProps = (locked: boolean) => ({ 'aria-disabled': locked ? true : undefined })

type Mode = 'view' | 'rename' | 'confirm'

type RowProps = {
  view: View
  entry: Entry
  current: boolean
  mode: Mode
  locked: boolean
  // ほかの図・部屋へ移って閉じる（いま見ているものは、閉じるだけ）
  onSelect: () => void
  // 欄・確かめを開く。開けなかった（別の行の欄に書きかけがある）ときは偽
  onOpen: (mode: 'rename' | 'confirm') => boolean
  onClose: () => void
  // 変える欄の書きかけ
  onDirty: (dirty: boolean) => void
  rename: (input: NameInput) => Promise<unknown>
  // 消す。成功したら真
  remove: () => Promise<boolean>
  // 消すの誤り（404 は、持ち主が行の外に文を出す）
  removeError: string | null
}

// 一覧の 1 行（場所のモーダルと同じ形）。名前（押すと移る）、いまのものの印、鉛筆（変える）とごみ箱（消す）。
// 変えるときは、その行が欄に替わる。消すときは、その行で確かめる。欄・確かめから戻ったら、開いたボタンへ焦点を戻す
function ManageRow({ view, entry, current, mode, locked, onSelect, onOpen, onClose, onDirty, rename, remove, removeError }: RowProps) {
  const texts = TEXTS[view]
  const renameButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const cancelRemove = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<Mode | null>(null)
  const { busy, run } = useBusy()
  const blocked = busy || locked
  const requestClose = useRequestClose()

  useEffect(() => {
    if (mode === 'confirm') cancelRemove.current?.focus()
    else if (mode === 'view' && returnTo.current === 'rename') renameButton.current?.focus()
    else if (mode === 'view' && returnTo.current === 'confirm') removeButton.current?.focus()
    returnTo.current = null
  }, [mode])

  const close = () => {
    if (blocked) return
    returnTo.current = mode
    onClose()
  }
  // Esc は、確かめだけを閉じる（モーダルは閉じない。Modal は、preventDefault された Esc を見ない）
  const onEscape = (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    close()
  }

  if (mode === 'rename') {
    // 保存できたら、行に戻ったときに、鉛筆へ焦点を戻す（失敗したら、欄に残る。404 なら、行の外の文へ）
    const save = async (input: NameInput) => {
      returnTo.current = 'rename'
      try {
        await rename(input)
      } catch (e) {
        returnTo.current = null
        throw e
      }
    }
    return (
      <li>
        <div className="place-row-wide">
          {view === 'diagram' ? (
            <NameForm
              nameLabel={texts.nameLabel}
              tooManyText={texts.tooMany}
              initial={{ name: entry.name }}
              submitLabel="保存する"
              save={save}
              onCancel={close}
              onDirtyChange={onDirty}
              focusOnOpen
            />
          ) : (
            <RoomForm room={entry.room} submitLabel="保存する" save={save} onCancel={close} onDirtyChange={onDirty} focusOnOpen />
          )}
        </div>
      </li>
    )
  }

  return (
    <li>
      <span className="place-main">
        <button
          type="button"
          className="place-name"
          aria-current={current ? 'true' : undefined}
          {...lockedProps(locked)}
          onClick={() => {
            if (locked) return
            // いま見ているものは、閉じるだけ。ほかは、移って閉じる。どちらも閉じるボタンと同じ道（書きかけがあれば確かめる）
            if (current) requestClose?.()
            else if (requestClose) requestClose(onSelect)
            else onSelect()
          }}
        >
          {entry.name}
        </button>
        {current && (
          <span className="place-current">
            <IconCheck aria-hidden="true" focusable="false" />
            {texts.current}
          </span>
        )}
      </span>
      {entry.room && (
        <span className="small">
          {entry.room.width_cm} × {entry.room.depth_cm} cm
        </span>
      )}
      <span className="place-actions">
        <IconButton
          ref={renameButton}
          icon={IconEdit}
          label={texts.edit(entry.name)}
          busy={locked}
          onClick={() => {
            if (!locked) onOpen('rename')
          }}
        />
        <IconButton
          ref={removeButton}
          icon={IconDelete}
          label={`${entry.name}を消す`}
          danger
          busy={locked}
          onClick={() => {
            if (!locked) onOpen('confirm')
          }}
        />
      </span>
      {mode === 'confirm' && (
        <div className="confirm place-row-wide" onKeyDown={onEscape}>
          <p>{texts.confirm}</p>
          {removeError && (
            <p role="alert" className="error">
              {removeError}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              className="danger"
              {...lockedProps(blocked)}
              onClick={() => {
                if (blocked) return
                void run(remove)
              }}
            >
              削除を確定する
            </button>
            <button type="button" ref={cancelRemove} onClick={close} {...lockedProps(blocked)}>
              やめる
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

type Props = {
  placeId: number
  // いま見ているほう（結線図か配置図）
  view: View
  // いま見ている図・部屋（入口や、無い図・部屋のときは null）
  currentId: number | null
}

// 結線図・部屋の管理のモーダル（?m=manage。設計書 5.14「左のパネルと帯の直し」）。並びと操作は、場所のモーダルに合わせる。
// - 全部の行：名前を押すと、そこへ移って閉じる（いま見ているものは、閉じるだけ）。鉛筆で変える（部屋は大きさも）、ごみ箱で消す（行の中で確かめる）
// - 下に「足す」：作ると、そこへ移って閉じる
// - いま見ているものを消すと、残りの先頭へ移る（最後の 1 つなら入口へ）。モーダルは開いたまま（moveBehind）
// - 変える・消すが 404（別の画面で消されていた）：文を出して、graph を読み直す。いま見ているものが無くなっていたら、残りの先頭へ移る
// - 送る処理（作る、変える、消す、消した後の graph の直し）は、これまでの「管理」のタブと同じ関数（diagramApi、api）
// - 書きかけ（新しいものの名前、変える欄）は、Esc・閉じるボタン・ほかのものを選ぶときに確かめる。送信中は閉じない
// - モーダルが開いている間は、後ろ（#root）の知らせが読み上げられないので、知らせと誤りは、モーダルの中に出す
export default function ManageModal({ placeId, view, currentId }: Props) {
  const texts = TEXTS[view]
  const { close, leaveTo, moveBehind } = useModal()
  const paths = usePlacePaths()
  const client = useQueryClient()
  const graphKey = placeKeys.graph(placeId)
  const graph = useQuery({ queryKey: graphKey, queryFn: () => getGraph(placeId) })
  const locked = useIsMutating({ mutationKey: editKey }) > 0
  const newId = useId()

  const [editing, setEditing] = useState<{ id: number; mode: 'rename' | 'confirm' } | null>(null)
  const [editDirty, setEditDirty] = useState(false)
  const [newDirty, setNewDirty] = useState(false)
  // 終わった操作の知らせ（role="status"。いつも置いておき、中身だけを替える）
  const [status, setStatus] = useState('')
  // 一覧の外の誤り。出すたびに seq を増やし、焦点を文へ移す（行や確かめが消えて、焦点が body に落ちないように）
  const [alert, setAlertState] = useState<{ text: string; seq: number } | null>(null)
  const setAlert = (text: string | null) => setAlertState((a) => (text === null ? null : { text, seq: (a?.seq ?? 0) + 1 }))
  const alertRef = useRef<HTMLParagraphElement>(null)
  const alertSeq = alert?.seq
  useEffect(() => {
    if (alertSeq !== undefined) alertRef.current?.focus()
  }, [alertSeq])
  // 消した後は、一覧（0 個なら「まだありません」の文）へ焦点を移す
  const listRef = useRef<HTMLElement | null>(null)
  const [focusSeq, setFocusSeq] = useState(0)
  useEffect(() => {
    if (focusSeq > 0) listRef.current?.focus()
  }, [focusSeq])

  const entries = entriesOf(graph.data, view)
  const pathOf = (id?: number) => (view === 'diagram' ? paths.diagram(placeId, id) : paths.plan(placeId, id))
  const dirty = () => newDirty || (editing?.mode === 'rename' && editDirty)

  const begin = () => {
    setStatus('')
    setAlert(null)
  }
  const stopEditing = () => {
    setEditing(null)
    setEditDirty(false)
  }
  // 別の画面で消されていた（404）：文を出し、graph を読み直す。いま見ているものが無くなっていたら、残りの先頭（無ければ入口）へ移る
  const onGone = (id: number) => {
    stopEditing()
    setAlert(texts.gone)
    void client.invalidateQueries({ queryKey: graphKey, exact: true }).then(() => {
      if (id !== currentId) return
      const rest = entriesOf(client.getQueryData<Graph>(graphKey), view)
      if (!rest || rest.some((e) => e.id === currentId)) return
      moveBehind(pathOf(rest[0]?.id))
    })
  }
  // 場所が別の画面で消されていたら、graph を取り直す（ページが「場所が見つかりません」を出す）
  const refetchIfNotFound = (e: unknown) => {
    if (codeOf(e) === 'NOT_FOUND') void client.invalidateQueries({ queryKey: graphKey, exact: true })
  }

  // 作った後は、先に移ってから（モーダルを閉じてから）、graph に足す。graph を先に直すと、入口のページが
  // 「最初の図・部屋へ移る」を、開いているモーダル（?m=manage）を付けたまま行い、閉じる移動と競う
  const create = useMutation({
    mutationKey: editKey,
    mutationFn: async (input: NameInput): Promise<{ kind: 'diagram'; diagram: GraphDiagram } | { kind: 'room'; room: Room }> => {
      if (view === 'diagram') return { kind: 'diagram', diagram: await createDiagram(placeId, input.name) }
      return { kind: 'room', room: await createRoom(placeId, { name: input.name, width_cm: input.width_cm ?? 0, depth_cm: input.depth_cm ?? 0 }) }
    },
    onSuccess: (saved) => {
      if (saved.kind === 'diagram') {
        leaveTo(pathOf(saved.diagram.id))
        void afterDiagramSaved(client, placeId, saved.diagram)
      } else {
        leaveTo(pathOf(saved.room.id))
        void afterRoomSaved(client, placeId, saved.room)
      }
    },
    onError: refetchIfNotFound,
  })
  const rename = useMutation({
    mutationKey: editKey,
    mutationFn: async ({ id, input }: { id: number; input: NameInput }): Promise<string> => {
      if (view === 'diagram') {
        const saved = await renameDiagram(id, input.name)
        void afterDiagramSaved(client, placeId, saved)
        return saved.name
      }
      const saved = await updateRoom(id, { name: input.name, width_cm: input.width_cm ?? 0, depth_cm: input.depth_cm ?? 0 })
      void afterRoomSaved(client, placeId, saved)
      return saved.name
    },
    onSuccess: (name) => {
      stopEditing()
      setStatus(`名前を「${name}」に変えました`)
    },
    onError: (e, { id }) => {
      if (codeOf(e) === 'NOT_FOUND') onGone(id)
    },
  })
  const remove = useMutation({
    mutationKey: editKey,
    mutationFn: async (entry: Entry) => {
      await (view === 'diagram' ? deleteDiagram(entry.id) : deleteRoom(entry.id))
    },
    onSuccess: (_, entry) => {
      // 消す前の並びから、残りの先頭を決める。いま見ているものなら、先に移ってから、graph を直す
      // （先に直すと、後ろのページが、移る前に「見つかりません」を描く）
      const rest = (entriesOf(client.getQueryData<Graph>(graphKey), view) ?? []).filter((e) => e.id !== entry.id)
      if (entry.id === currentId) moveBehind(pathOf(rest[0]?.id))
      void (view === 'diagram' ? afterDiagramDeleted(client, placeId, entry.id) : afterRoomDeleted(client, placeId, entry.id))
      stopEditing()
      setStatus(`「${entry.name}」を消しました`)
      setFocusSeq((n) => n + 1)
    },
    onError: (e, entry) => {
      if (codeOf(e) === 'NOT_FOUND') onGone(entry.id)
    },
  })
  const removeError =
    remove.error && codeOf(remove.error) !== 'NOT_FOUND' && codeOf(remove.error) !== 'UNAUTHENTICATED' ? messageFor(codeOf(remove.error)) : null

  // 欄・確かめを開く。別の行の変える欄に書きかけがあれば、切り替えずに、その欄へ焦点を戻す
  const openRow = (entry: Entry, mode: 'rename' | 'confirm'): boolean => {
    if (editing?.mode === 'rename' && editing.id !== entry.id && editDirty) {
      listRef.current?.querySelector<HTMLInputElement>('.room-form input')?.focus()
      return false
    }
    begin()
    remove.reset()
    setEditDirty(false)
    setEditing({ id: entry.id, mode })
    return true
  }

  const createForm =
    view === 'diagram' ? (
      <NameForm
        nameLabel={texts.nameLabel}
        tooManyText={texts.tooMany}
        submitLabel={texts.create}
        save={(input) => create.mutateAsync(input)}
        onDirtyChange={setNewDirty}
      />
    ) : (
      <RoomForm submitLabel={texts.create} save={(input) => create.mutateAsync(input)} onDirtyChange={setNewDirty} />
    )

  return (
    <Modal title={texts.title} guard={dirty} busy={locked} onClose={close}>
      <p role="status" className="places-status">
        {status}
      </p>
      {alert && (
        <p role="alert" className="error" ref={alertRef} tabIndex={-1}>
          {alert.text}
        </p>
      )}
      {graph.isPending && graph.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {graph.isError && !graph.data && codeOf(graph.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(graph.error))}</p>
          <button type="button" onClick={() => void graph.refetch()} {...lockedProps(graph.isFetching)}>
            やり直す
          </button>
        </div>
      )}
      {entries && (
        <>
          {entries.length === 0 ? (
            <p
              className="empty"
              tabIndex={-1}
              ref={(el) => {
                listRef.current = el
              }}
            >
              まだありません
            </p>
          ) : (
            <ul
              className="place-list"
              tabIndex={-1}
              aria-label={texts.list}
              ref={(el) => {
                listRef.current = el
              }}
            >
              {entries.map((entry) => (
                <ManageRow
                  key={entry.id}
                  view={view}
                  entry={entry}
                  current={entry.id === currentId}
                  mode={editing?.id === entry.id ? editing.mode : 'view'}
                  locked={locked}
                  onSelect={() => leaveTo(pathOf(entry.id))}
                  onOpen={(mode) => openRow(entry, mode)}
                  onClose={stopEditing}
                  onDirty={setEditDirty}
                  rename={(input) => rename.mutateAsync({ id: entry.id, input })}
                  remove={async () => {
                    try {
                      await remove.mutateAsync(entry)
                      return true
                    } catch {
                      return false
                    }
                  }}
                  removeError={editing?.id === entry.id ? removeError : null}
                />
              ))}
            </ul>
          )}
          <section className="place-new" aria-labelledby={newId}>
            <h3 id={newId}>{texts.newHeading}</h3>
            {createForm}
          </section>
        </>
      )}
    </Modal>
  )
}
