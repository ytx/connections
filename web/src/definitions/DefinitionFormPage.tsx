import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useModal } from '../app/useModal'
import Modal from '../ui/Modal'
import { useRequestClose } from '../ui/modalClose'
import { afterSave, createDefinition, definitionKeys, getDefinition, updateDefinition } from './api'
import DefinitionForm from './DefinitionForm'
import { DefinitionNotFound } from './DefinitionPage'
import { emptyForm, fromDetail } from './form'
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

// 定義の登録のモーダル（?m=def-new）。保存できたら、内容のモーダルへ。「やめる」は閉じる
export function NewDefinitionModal() {
  const onSaved = useSaved()
  const { close } = useModal()
  const [dirty, setDirty] = useState(false)
  const create = useMutation({ mutationKey: definitionKeys.writing, mutationFn: createDefinition, onSuccess: onSaved })
  return (
    <Modal title="定義を登録" size="wide" guard={() => dirty} busy={create.isPending} onClose={close}>
      <DefinitionForm
        initial={emptyForm()}
        submitLabel="登録する"
        error={create.error}
        onSubmit={(input) => create.mutateAsync(input)}
        onDirty={setDirty}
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
