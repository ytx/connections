import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { messageFor } from '../api/session'
import { announcePlaced, current as placeTarget } from '../app/placeTarget'
import { codeOf } from '../app/queryClient'
import { useModal } from '../app/useModal'
import Modal from '../ui/Modal'
import { useRequestClose } from '../ui/modalClose'
import { afterSave, createDefinition, definitionKeys, getDefinition, updateDefinition } from './api'
import DefinitionForm from './DefinitionForm'
import { DefinitionNotFound } from './DefinitionPage'
import { DEF_DRAFT, DEF_NOTICE, readDraftState, useTakenState } from './draft'
import { titleOf } from './format'
import { emptyForm, fromDetail } from './form'
import { unplacedText, type Outcome } from '../places/outcome'
import type { DefinitionInput, Detail } from './types'

// 保存の後は、関係する問い合わせ（一覧、探す、図の箱の題名とポート）を取り直し、内容のモーダルへ移る（?m= を置き換える）
function useSaved() {
  const client = useQueryClient()
  const { swap } = useModal()
  return (saved: Detail) => {
    void afterSave(client, saved)
    swap({ kind: 'def', id: saved.id })
  }
}

// フォームの下の「やめる」。閉じるボタンと同じ道（送信中は動かない。書きかけがあれば確かめる）で、to を行う
function Cancel({ onCancel }: { onCancel: () => void }) {
  const request = useRequestClose()
  return (
    <p>
      <button type="button" onClick={() => (request ? request(onCancel) : onCancel())}>
        やめる
      </button>
    </p>
  )
}

// 定義の登録のモーダル（?m=def-new）。保存できたら、内容のモーダルへ。「やめる」は閉じる。
// 一覧の上の入力の「作る」の行から開いたときは、履歴の state（DEF_DRAFT）に、欄の中身と、上に出す 1 文と、置くか（place）が入っている
// （最初に描いたときに読み、state からは消す。読み込み直すと、空の登録になる）。
// place が真で、いま開いている図が置く先を届け出ていれば（placeTarget）、ボタンは「保存して置く」：保存の後、置いて、モーダルを閉じ、
// 置いた知らせを出す（モーダルを閉じ終えてから。開いている間は #root が inert で、その中の知らせは読み上げられないため）。保存は通り、置くのに失敗したら、定義は残し、定義の画面へ移って、理由を出す。置く先が無いときは、いまの「登録する」
export function NewDefinitionModal() {
  const onSaved = useSaved()
  const client = useQueryClient()
  const { close, swap } = useModal()
  const [dirty, setDirty] = useState(false)
  const draft = readDraftState({ [DEF_DRAFT]: useTakenState(DEF_DRAFT) })
  const [initial] = useState(() => draft?.form ?? emptyForm())
  const placing = draft?.place === true && placeTarget() !== null
  const noticeId = useId()
  // 置けた定義の題名。モーダルが無くなったとき（閉じ終えて、Modal が #root の inert を外した後）に、知らせる。
  // 描画の後の effect の片付けは、Modal の inert を外す片付け（layout）より後に走る
  const placedTitle = useRef<string | null>(null)
  useEffect(
    () => () => {
      if (placedTitle.current !== null) announcePlaced(placedTitle.current)
      placedTitle.current = null
    },
    [],
  )
  const saved = async (d: Detail) => {
    const place = draft?.place === true ? placeTarget() : null
    if (place === null) return onSaved(d)
    void afterSave(client, d)
    let outcome: Outcome
    try {
      outcome = await place({ ...d, port_count: d.ports.length })
    } catch (e) {
      // 投げられた誤りも、置けなかった理由にする（保存は通っている）
      outcome = { ok: false, fields: {}, top: messageFor(codeOf(e)), closed: false }
    }
    if (outcome.ok) {
      placedTitle.current = titleOf(d)
      close()
      return
    }
    swap({ kind: 'def', id: d.id }, undefined, { [DEF_NOTICE]: `定義を保存しました。${unplacedText(outcome) ?? '置けませんでした'}` })
  }
  const create = useMutation({ mutationKey: definitionKeys.writing, mutationFn: createDefinition, onSuccess: saved })
  return (
    <Modal title="定義を登録" size="wide" guard={() => dirty} busy={create.isPending} onClose={close} describedBy={draft?.notice ? noticeId : undefined}>
      {draft?.notice && (
        <p id={noticeId} className="notice">
          {draft.notice}
        </p>
      )}
      <DefinitionForm
        initial={initial}
        submitLabel={placing ? '保存して置く' : '登録する'}
        error={create.error}
        onSubmit={(input) => create.mutateAsync(input)}
        onDirty={setDirty}
        creating
      />
      <Cancel onCancel={close} />
    </Modal>
  )
}

// 定義の変更のモーダル（?m=def-edit:{id}）。別の定義の変更に移ったときに、
// 前の定義の内容と版番号が残らないよう、id ごとに作り直す
export function EditDefinitionModal({ id }: { id: number }) {
  return <EditDefinition key={id} id={id} />
}

function EditDefinition({ id }: { id: number }) {
  const onSaved = useSaved()
  const { close, swap } = useModal()
  const [dirty, setDirty] = useState(false)
  const detail = useQuery({
    queryKey: definitionKeys.detail(id),
    queryFn: () => getDefinition(id),
  })
  // フォームの元にした内容。読み込んだときの 1 回だけ決め、裏で取り直しても変えない
  // （変えると、送る版番号が、見ていない内容のものになる）。「読み込み直す」で取り直す
  const [base, setBase] = useState<Detail | null>(null)
  // 読み込み直すたびに数を増やして、フォームを作り直す（入力を、読み込み直した内容にする）
  const [generation, setGeneration] = useState(0)
  if (base === null && detail.data && !detail.isFetching) setBase(detail.data)

  const update = useMutation({
    mutationKey: definitionKeys.writing,
    mutationFn: ({ version, input }: { version: number; input: DefinitionInput }) => updateDefinition(id, version, input),
    onSuccess: onSaved,
  })

  // ほかの人の定義は直せない。内容のモーダルへ置き換える
  const notMine = base !== null && !base.mine
  useEffect(() => {
    if (notMine) swap({ kind: 'def', id })
  }, [notMine, swap, id])

  const reload = async () => {
    const r = await detail.refetch()
    if (r.isSuccess) {
      update.reset()
      setBase(r.data)
      setGeneration((g) => g + 1)
      setDirty(false)
    }
  }

  if (detail.isError && codeOf(detail.error) === 'NOT_FOUND') return <DefinitionNotFound />
  if (base === null || notMine) {
    return (
      // 読み込みの後は、フォームのモーダルを作り直す（開いたときと同じく、最初の欄へ焦点が入る）
      <Modal key="loading" title="定義を変更" size="wide" onClose={close}>
        {detail.isError && codeOf(detail.error) !== 'UNAUTHENTICATED' ? (
          <div role="alert" className="error">
            <p>{messageFor(codeOf(detail.error))}</p>
            <button type="button" onClick={() => detail.refetch()} disabled={detail.isFetching}>
              やり直す
            </button>
          </div>
        ) : (
          !detail.isError && <p>読み込み中…</p>
        )}
      </Modal>
    )
  }

  return (
    <Modal key="form" title="定義を変更" size="wide" guard={() => dirty} busy={update.isPending} onClose={close}>
      {/* 読み込み直しに失敗したとき（入力はそのまま残す） */}
      {detail.isError && codeOf(detail.error) !== 'UNAUTHENTICATED' && (
        <p role="alert" className="error">
          {messageFor(codeOf(detail.error))}
        </p>
      )}
      <DefinitionForm
        key={generation}
        initial={fromDetail(base)}
        submitLabel="保存する"
        error={update.error}
        onSubmit={(input) => update.mutateAsync({ version: base.version, input })}
        onReload={() => void reload()}
        onDirty={setDirty}
      />
      <Cancel onCancel={() => swap({ kind: 'def', id: base.id })} />
    </Modal>
  )
}
