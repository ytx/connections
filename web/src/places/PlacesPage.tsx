import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiFailure } from '../api/client'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'
import { placeKeys } from './keys'
import { afterPlaceDeleted, afterPlaceSaved, createPlace, deletePlace, listPlaces, renamePlace } from './placesApi'
import type { Place } from './placeTypes'

// サーバの上限（Places::NAME_MAX）
const NAME_MAX = 60

// 欄の誤り（422 の fields.name）と、フォームの上に出す文。ログインの切れは、ログインの画面に任せる
function errorsOf(error: Error | null): { field?: string; top?: string } {
  if (!error) return {}
  const field = error instanceof ApiFailure ? error.error.fields.name : undefined
  if (field) return { field }
  const code = codeOf(error)
  if (code === 'UNAUTHENTICATED') return {}
  return { top: code === 'TOO_MANY' ? '場所は 20 個までです' : messageFor(code) }
}

// 場所を作る。作ったら、その場所の結線図へ進む（モーダルの中では、モーダルを開いた履歴を置き換える）
function CreatePlaceForm({ replace }: { replace: boolean }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const id = useId()
  const [name, setName] = useState('')
  const create = useMutation({
    mutationFn: (value: string) => createPlace(value),
    onSuccess: (place) => {
      navigate(`/places/${place.id}`, { replace })
      void afterPlaceSaved(client)
    },
  })
  // 送っている最中は、もう 1 回は送らない（useBusy の ref で、描き直しの前の 2 回目も止める）
  const { busy, run } = useBusy()
  const submit = (e: FormEvent) => {
    e.preventDefault()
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
        <button type="submit" className="primary" disabled={busy}>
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

// 一覧の 1 行。名前を変えるときは、その行が欄に切り替わる。消すときは、その行で確かめる
function PlaceRow({ place, replace }: { place: Place; replace: boolean }) {
  const client = useQueryClient()
  const id = useId()
  const [mode, setMode] = useState<Mode>('view')
  const [name, setName] = useState(place.name)
  const renameButton = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const cancelRemove = useRef<HTMLButtonElement>(null)
  // 欄や確かめから戻ったとき、フォーカスを、開いたボタンに戻す
  const returnTo = useRef<Mode | null>(null)

  // 別の画面で消されていたら（404）、一覧を取り直す（その行は消える）
  const onError = (e: Error) => {
    if (codeOf(e) === 'NOT_FOUND') void client.invalidateQueries({ queryKey: placeKeys.list() })
  }
  const rename = useMutation({
    mutationFn: (value: string) => renamePlace(place.id, value),
    onSuccess: (saved) => {
      client.setQueryData<Place[]>(placeKeys.list(), (list) => list?.map((p) => (p.id === saved.id ? saved : p)))
      returnTo.current = 'rename'
      setMode('view')
      void afterPlaceSaved(client, saved.id)
    },
    onError,
  })
  const remove = useMutation({
    mutationFn: () => deletePlace(place.id),
    onSuccess: () => {
      client.setQueryData<Place[]>(placeKeys.list(), (list) => list?.filter((p) => p.id !== place.id))
      void afterPlaceDeleted(client, place.id)
    },
    onError,
  })
  const { busy, run } = useBusy()

  useEffect(() => {
    if (mode === 'rename') nameInput.current?.focus()
    else if (mode === 'confirm') cancelRemove.current?.focus()
    else if (returnTo.current === 'rename') renameButton.current?.focus()
    else if (returnTo.current === 'confirm') removeButton.current?.focus()
    returnTo.current = null
  }, [mode])

  const open = (next: Mode) => {
    rename.reset()
    remove.reset()
    setName(place.name)
    setMode(next)
  }
  const close = () => {
    returnTo.current = mode
    setMode('view')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(() => rename.mutateAsync(name))
  }

  if (mode === 'rename') {
    const { field, top } = errorsOf(rename.error)
    return (
      <li>
        <form className="place-rename" onSubmit={submit} noValidate>
          <input
            ref={nameInput}
            aria-label="新しい名前"
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // Esc は、欄だけを閉じる（モーダルの中なら、モーダルは閉じない）
              if (e.key !== 'Escape') return
              e.preventDefault()
              if (!busy) close()
            }}
            aria-invalid={field ? true : undefined}
            aria-describedby={field ? `${id}-error` : undefined}
          />
          <button type="submit" className="primary" disabled={busy}>
            保存する
          </button>
          <button type="button" onClick={close} disabled={busy}>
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

  const removeError = mode === 'confirm' ? errorsOf(remove.error).top : undefined
  return (
    <li>
      <Link to={`/places/${place.id}`} replace={replace} className="place-name">
        {place.name}
      </Link>
      <span className="small">実物 {place.item_count} 個</span>
      {mode === 'view' && (
        <span className="place-actions">
          <button type="button" ref={renameButton} onClick={() => open('rename')}>
            名前を変える
          </button>
          <button type="button" ref={removeButton} className="danger-outline" onClick={() => open('confirm')}>
            削除する
          </button>
        </span>
      )}
      {mode === 'confirm' && (
        <div className="confirm place-row-wide">
          <p>
            {place.item_count > 0 ? `この場所の実物 ${place.item_count} 個と、その結線も消えます` : 'この場所を消します'}
          </p>
          {removeError && (
            <p role="alert" className="error">
              {removeError}
            </p>
          )}
          <div className="actions">
            <button type="button" className="danger" onClick={() => void run(() => remove.mutateAsync())} disabled={busy}>
              削除を確定する
            </button>
            <button type="button" ref={cancelRemove} onClick={close} disabled={busy}>
              やめる
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

// 場所の一覧。区切り 9 の Task 6 で作り直すまで、場所のモーダル（?m=places）の中に、仮に入れる（inModal）。
// モーダルの中では、見出しを出さず（モーダルの見出しがある）、場所へ移るときは、モーダルを開いた履歴を置き換える
// （「戻る」で、モーダルが開き直さないように）
export default function PlacesPage({ inModal = false }: { inModal?: boolean }) {
  const list = useQuery({ queryKey: placeKeys.list(), queryFn: listPlaces })
  const empty = list.data?.length === 0

  return (
    <>
      {!inModal && <h1>場所</h1>}
      {list.isPending && list.fetchStatus !== 'idle' && <p>読み込み中…</p>}
      {list.isError && codeOf(list.error) !== 'UNAUTHENTICATED' && (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(list.error))}</p>
          <button type="button" onClick={() => list.refetch()} disabled={list.isFetching}>
            やり直す
          </button>
        </div>
      )}
      {empty && (
        <div className="empty">
          <p>場所を作ると、機器を置いて、つなげます</p>
          <CreatePlaceForm replace={inModal} />
        </div>
      )}
      {list.data && list.data.length > 0 && (
        <>
          <ul className="place-list">
            {list.data.map((p) => (
              <PlaceRow key={p.id} place={p} replace={inModal} />
            ))}
          </ul>
          <section className="place-new" aria-labelledby="place-new-heading">
            <h2 id="place-new-heading">新しい場所</h2>
            <CreatePlaceForm replace={inModal} />
          </section>
        </>
      )}
    </>
  )
}
