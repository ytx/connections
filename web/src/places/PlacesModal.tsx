import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router'
import { ApiFailure } from '../api/client'
import { useCachedAt } from '../api/offline'
import { messageFor } from '../api/session'
import { forgetLast, rememberDeleted } from '../app/lastOpened'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { useModal } from '../app/useModal'
import IconButton from '../ui/IconButton'
import { IconCheck, IconDelete, IconEdit } from '../ui/icons'
import Modal from '../ui/Modal'
import { useRequestClose } from '../ui/modalClose'
import { getGraph } from './api'
import { diagramPath } from './diagram/paths'
import { placeKeys } from './keys'
import { afterPlaceDeleted, afterPlaceSaved, createPlace, deletePlace, listPlaces, newestPlace, placeEditKey, renamePlace } from './placesApi'
import type { Place } from './placeTypes'
import ShareLink from './ShareLink'

// サーバの上限（Places::NAME_MAX）
const NAME_MAX = 60

// 場所の書き込み（作る、名前を変える、消す、公開リンク）の印。どれかを送っている間は、モーダルを閉じない（Modal の busy）
const editKey = placeEditKey

// 一覧が、ほかの画面で変わっていたときの文（選んだ・名前を変えようとした場所が、もう無い）
const GONE = 'その場所は見つかりません。ほかの画面で消された可能性があります'

// URL の場所の id（/places/{id} と、その下）。場所の外（定義のページなど）なら null
function placeIdOf(pathname: string): number | null {
  const m = /^\/places\/([1-9][0-9]*)(?:\/|$)/.exec(pathname)
  return m ? Number(m[1]) : null
}

// 欄の誤り（422 の fields.name）と、欄の外に出す文。鍵の切れは、案内の画面に任せる
function errorsOf(error: Error | null): { field?: string; top?: string } {
  if (!error) return {}
  const field = error instanceof ApiFailure ? error.error.fields.name : undefined
  if (field) return { field }
  const code = codeOf(error)
  if (code === 'UNAUTHENTICATED') return {}
  return { top: code === 'TOO_MANY' ? '場所は 20 個までです' : messageFor(code) }
}

// 一覧が変わっていたことを示す誤り（行の外に文を出し、一覧を取り直す）。その文
function goneMessageOf(error: Error | null): string | null {
  const code = codeOf(error)
  if (code === 'NOT_FOUND') return GONE
  if (code === 'LAST_PLACE') return messageFor(code)
  return null
}

// 送信中のボタン（aria-disabled。焦点は残る）
const lockedProps = (locked: boolean) => ({ 'aria-disabled': locked ? true : undefined })

type CreateProps = {
  name: string
  setName: (v: string) => void
  locked: boolean
  onCreated: (place: Place) => void
}

// 場所を作る欄。作ったら、その場所へ移る（onCreated）
function CreatePlaceForm({ name, setName, locked, onCreated }: CreateProps) {
  const client = useQueryClient()
  const id = useId()
  const create = useMutation({
    mutationKey: editKey,
    mutationFn: (value: string) => createPlace(value),
    onSuccess: (place) => {
      onCreated(place)
      void afterPlaceSaved(client)
    },
  })
  // 送っている最中は、もう 1 回は送らない（useBusy の ref で、描き直しの前の 2 回目も止める）
  const { busy, run } = useBusy()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (locked) return
    void run(() => create.mutateAsync(name))
  }
  const { field, top } = errorsOf(create.error)
  return (
    <form className="place-create" onSubmit={submit} noValidate>
      {top && (
        <p role="alert" className="error">
          {top}
        </p>
      )}
      <label htmlFor={`${id}-name`} className="field-label">
        場所の名前
      </label>
      <div className="place-create-row">
        <input
          id={`${id}-name`}
          value={name}
          maxLength={NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={field ? true : undefined}
          aria-describedby={field ? `${id}-error` : undefined}
        />
        <button type="submit" className="primary" {...lockedProps(busy || locked)}>
          場所を作る
        </button>
      </div>
      {field && (
        <span id={`${id}-error`} className="field-error">
          {field}
        </span>
      )}
    </form>
  )
}

type Mode = 'view' | 'rename' | 'confirm'

type RowProps = {
  place: Place
  // いま開いている場所
  current: boolean
  // 最後の 1 つ（消せない）
  only: boolean
  mode: Mode
  // 名前を変える欄の値（書きかけを、モーダルの guard が見る）
  draft: string
  setDraft: (v: string) => void
  // どれかを送っている間
  locked: boolean
  // ほかの場所へ移る（いまの場所は、行の中で閉じる）
  onSelect: () => void
  // 欄・確かめを開く。開けなかった（別の行の欄に書きかけがある）ときは偽
  onOpen: (mode: 'rename' | 'confirm') => boolean
  onClose: () => void
  onRenamed: (saved: Place) => void
  onDeleted: () => void
  // 一覧が変わっていた（404、LAST_PLACE）
  onGone: (message: string) => void
  // 通信がない（端末の控えを使っている）。名前を押して移るだけ（名前を変える、消す、公開リンクを出さない）
  offline: boolean
}

// 一覧の 1 行。名前を変えるときは、その行が欄に切り替わる。消すときは、その行で確かめる
function PlaceRow({ place, current, only, mode, draft, setDraft, locked, onSelect, onOpen, onClose, onRenamed, onDeleted, onGone, offline }: RowProps) {
  const client = useQueryClient()
  const id = useId()
  // 焦点を戻すボタン
  const renameButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const cancelRemove = useRef<HTMLButtonElement>(null)
  // 欄や確かめから戻ったとき、フォーカスを、開いたボタンに戻す
  const returnTo = useRef<Mode | null>(null)

  const onError = (e: Error) => {
    const gone = goneMessageOf(e)
    if (gone) onGone(gone)
  }
  const rename = useMutation({
    mutationKey: editKey,
    mutationFn: (value: string) => renamePlace(place.id, value),
    onSuccess: (saved) => {
      client.setQueryData<Place[]>(placeKeys.list(), (list) => list?.map((p) => (p.id === saved.id ? saved : p)))
      returnTo.current = 'rename'
      onRenamed(saved)
      void afterPlaceSaved(client, saved.id)
    },
    onError,
  })
  const remove = useMutation({
    mutationKey: editKey,
    mutationFn: () => deletePlace(place.id),
    onSuccess: () => {
      client.setQueryData<Place[]>(placeKeys.list(), (list) => list?.filter((p) => p.id !== place.id))
      forgetLast(place.id)
      rememberDeleted(place.id)
      onDeleted()
      void afterPlaceDeleted(client, place.id)
    },
    onError,
  })
  const { busy, run } = useBusy()
  const blocked = busy || locked
  const requestClose = useRequestClose()

  useEffect(() => {
    if (mode === 'rename') nameInput.current?.focus()
    else if (mode === 'confirm') cancelRemove.current?.focus()
    else if (returnTo.current === 'rename') renameButton.current?.focus()
    else if (returnTo.current === 'confirm') removeButton.current?.focus()
    returnTo.current = null
  }, [mode])

  const open = (next: 'rename' | 'confirm') => {
    if (!onOpen(next)) return
    rename.reset()
    remove.reset()
  }
  const close = () => {
    if (blocked) return
    returnTo.current = mode
    onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (blocked) return
    void run(() => rename.mutateAsync(draft))
  }
  // Esc は、欄・確かめだけを閉じる（モーダルは閉じない。Modal は、preventDefault された Esc を見ない）
  const onEscape = (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    close()
  }

  if (mode === 'rename' && !offline) {
    const { field, top } = goneMessageOf(rename.error) ? {} : errorsOf(rename.error)
    return (
      <li>
        <form className="place-rename" onSubmit={submit} noValidate>
          <input
            ref={nameInput}
            aria-label="新しい名前"
            value={draft}
            maxLength={NAME_MAX}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onEscape}
            aria-invalid={field ? true : undefined}
            aria-describedby={field ? `${id}-error` : undefined}
          />
          <button type="submit" className="primary" {...lockedProps(blocked)}>
            保存する
          </button>
          <button type="button" onClick={close} {...lockedProps(blocked)}>
            やめる
          </button>
          {field && (
            <span id={`${id}-error`} className="field-error place-row-wide">
              {field}
            </span>
          )}
          {top && (
            <p role="alert" className="error place-row-wide">
              {top}
            </p>
          )}
        </form>
      </li>
    )
  }

  const removeError = mode === 'confirm' && !goneMessageOf(remove.error) ? errorsOf(remove.error).top : undefined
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
            // いまの場所は、閉じるだけ。ほかの場所は、移る。どちらも閉じるボタンと同じ道（書きかけがあれば確かめる）
            if (current) requestClose?.()
            else if (requestClose) requestClose(onSelect)
            else onSelect()
          }}
        >
          {place.name}
        </button>
        {current && (
          <span className="place-current">
            <IconCheck aria-hidden="true" focusable="false" />
            いまの場所
          </span>
        )}
      </span>
      <span className="small">実物 {place.item_count} 個</span>
      {!offline && (
        <>
          <span className="place-actions">
            <IconButton ref={renameButton} icon={IconEdit} label={`${place.name}の名前を変える`} busy={locked} onClick={() => open('rename')} />
            <IconButton
              ref={removeButton}
              icon={IconDelete}
              label={`${place.name}を消す`}
              danger
              busy={locked}
              disabled={only}
              describedBy={only ? `${id}-only` : undefined}
              onClick={() => open('confirm')}
            />
          </span>
          {only && (
            <span id={`${id}-only`} className="small place-row-wide place-only">
              最後の場所は消せません
            </span>
          )}
          <ShareLink place={place} />
        </>
      )}
      {mode === 'confirm' && !offline && (
        <div className="confirm place-row-wide" onKeyDown={onEscape}>
          <p>{place.item_count > 0 ? `この場所の実物 ${place.item_count} 個と、その結線も消えます` : 'この場所を消します'}</p>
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
                if (!blocked) void run(() => remove.mutateAsync())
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

// 場所のモーダル（?m=places。設計書 5.14）。場所の一覧（いまの場所に印）、選ぶ、作る、名前を変える、消す。
// - 選ぶ：その場所の内容（graph。移った先が使う）を読んで、まだあることを確かめてから、結線図の入口へ移り、モーダルを閉じる
//   （1 度の移動）。読んでいる間は、閉じない・ほかの操作をしない（busy）。404 なら文を出し、一覧を取り直す。
//   書きかけがあれば、読みに行く前に確かめる。いまの場所なら、閉じるだけ（書きかけがあれば確かめる）。場所ごとの最後の図は覚えていないので、入口（最初の図へ送る）へ移る
// - 作る：作った場所の入口へ移り、モーダルを閉じる
// - いまの場所を消す：残りのうち、いちばん新しく変えた場所の入口へ、置き換えで移る。モーダルは開いたまま（続けて作る・消すができる）
// - 書きかけ（新しい場所の名前、名前を変える欄）は、Esc・閉じるボタン・ほかの場所を選ぶときに確かめる。送信中は閉じない
// - モーダルが開いている間は、後ろ（#root）の知らせが読み上げられないので、知らせと誤りは、モーダルの中に出す
export default function PlacesModal() {
  const { close, leaveTo, moveBehind } = useModal()
  const { pathname } = useLocation()
  const currentId = placeIdOf(pathname)
  const client = useQueryClient()
  const list = useQuery({ queryKey: placeKeys.list(), queryFn: listPlaces })
  const locked = useIsMutating({ mutationKey: editKey }) > 0
  const [editing, setEditing] = useState<{ id: number; mode: 'rename' | 'confirm' } | null>(null)
  const [draft, setDraft] = useState('')
  const [newName, setNewName] = useState('')
  // 終わった操作の知らせ（role="status"。いつも置いておき、中身だけを替える）と、一覧の外に出す誤り
  const [status, setStatus] = useState('')
  // 一覧の外の誤り。出すたびに seq を増やし、焦点を文へ移す（確かめや行が消えて、焦点が body に落ちないように）
  const [alert, setAlertState] = useState<{ text: string; seq: number } | null>(null)
  const setAlert = (text: string | null) => setAlertState((a) => (text === null ? null : { text, seq: (a?.seq ?? 0) + 1 }))
  const alertRef = useRef<HTMLParagraphElement>(null)
  const alertSeq = alert?.seq
  useEffect(() => {
    if (alertSeq !== undefined) alertRef.current?.focus()
  }, [alertSeq])
  const listRef = useRef<HTMLUListElement>(null)
  // 通信がない（端末の控えを使っている）間は、選んで移るだけ（設計書 5.19）
  const offline = useCachedAt() !== null
  // 選んで、移る先の内容を読んでいる間
  const { busy: selecting, run: runSelect } = useBusy()
  // どれかを送っている間と、選んで読んでいる間は、閉じない・ほかの操作をしない
  const blocked = locked || selecting

  const places = list.data
  const renaming = editing?.mode === 'rename' ? places?.find((p) => p.id === editing.id) : undefined
  const dirty = () => newName.trim() !== '' || (renaming !== undefined && draft !== renaming.name)

  const begin = () => {
    setStatus('')
    setAlert(null)
  }
  const onGone = (message: string) => {
    setEditing(null)
    setAlert(message)
    void client.invalidateQueries({ queryKey: placeKeys.list() })
  }
  const select = (place: Place) => {
    if (blocked) return
    begin()
    void runSelect(async () => {
      try {
        await client.fetchQuery({ queryKey: placeKeys.graph(place.id), queryFn: () => getGraph(place.id) })
      } catch (e) {
        const code = codeOf(e)
        if (code === 'NOT_FOUND') onGone(GONE)
        else if (code !== 'UNAUTHENTICATED') setAlert(messageFor(code))
        return
      }
      leaveTo(diagramPath(place.id))
    })
  }
  // 欄・確かめを開く。別の行の名前を変える欄に書きかけ（元の名前と違う）があれば、切り替えずに、その欄へ焦点を戻す
  const openRow = (place: Place, mode: 'rename' | 'confirm'): boolean => {
    if (renaming !== undefined && renaming.id !== place.id && draft !== renaming.name) {
      listRef.current?.querySelector<HTMLInputElement>('.place-rename input')?.focus()
      return false
    }
    begin()
    setDraft(place.name)
    setEditing({ id: place.id, mode })
    return true
  }
  const onDeleted = (place: Place) => {
    setEditing(null)
    setStatus(`「${place.name}」を消しました`)
    listRef.current?.focus()
    if (place.id !== currentId) return
    const next = newestPlace(client.getQueryData<Place[]>(placeKeys.list()) ?? [])
    if (next) moveBehind(diagramPath(next.id))
  }

  return (
    <Modal title="場所" guard={dirty} busy={blocked} onClose={close}>
      <p role="status" className="places-status">
        {status}
      </p>
      {alert && (
        <p role="alert" className="error" ref={alertRef} tabIndex={-1}>
          {alert.text}
        </p>
      )}
      {list.isPending && list.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {list.isError && !places && codeOf(list.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(list.error))}</p>
          <button type="button" onClick={() => void list.refetch()} {...lockedProps(list.isFetching)}>
            やり直す
          </button>
        </div>
      )}
      {places?.length === 0 && !offline && (
        <div className="empty">
          <p>場所を作ると、機器を置いて、つなげます</p>
          <CreatePlaceForm name={newName} setName={setNewName} locked={blocked} onCreated={(p) => leaveTo(diagramPath(p.id))} />
        </div>
      )}
      {places && places.length > 0 && (
        <>
          <ul className="place-list" ref={listRef} tabIndex={-1} aria-label="場所の一覧">
            {places.map((p) => (
              <PlaceRow
                key={p.id}
                place={p}
                current={p.id === currentId}
                only={places.length === 1}
                mode={editing?.id === p.id ? editing.mode : 'view'}
                draft={draft}
                setDraft={setDraft}
                locked={blocked}
                onSelect={() => select(p)}
                onOpen={(mode) => openRow(p, mode)}
                onClose={() => setEditing(null)}
                onRenamed={(saved) => {
                  setEditing(null)
                  setStatus(`名前を「${saved.name}」に変えました`)
                }}
                onDeleted={() => onDeleted(p)}
                onGone={onGone}
                offline={offline}
              />
            ))}
          </ul>
          {!offline && (
            <section className="place-new" aria-labelledby="place-new-heading">
              <h3 id="place-new-heading">新しい場所</h3>
              <CreatePlaceForm name={newName} setName={setNewName} locked={blocked} onCreated={(p) => leaveTo(diagramPath(p.id))} />
            </section>
          )}
        </>
      )}
    </Modal>
  )
}
