import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { messageFor } from '../api/session'
import { codeOf } from '../app/queryClient'
import { afterSave, createDefinition, definitionKeys, getDefinition, idFromParam, updateDefinition } from './api'
import DefinitionForm from './DefinitionForm'
import { DefinitionNotFound } from './DefinitionPage'
import { emptyForm, fromDetail } from './form'
import type { DefinitionInput, Detail } from './types'

// 保存の後は、関係する問い合わせを取り直し、定義の表示へ移る
function useSaved() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return (saved: Detail) => {
    void afterSave(client, saved)
    navigate(`/definitions/${saved.id}`)
  }
}

// 定義の登録（/definitions/new）
export function NewDefinitionPage() {
  const onSaved = useSaved()
  const create = useMutation({ mutationFn: createDefinition, onSuccess: onSaved })
  return (
    <>
      <h1>定義を登録</h1>
      <DefinitionForm
        initial={emptyForm()}
        submitLabel="登録する"
        busy={create.isPending}
        error={create.error}
        onSubmit={(input) => create.mutate(input)}
      />
      <p>
        <Link to="/definitions">やめる</Link>
      </p>
    </>
  )
}

// 定義の変更（/definitions/:id/edit）。同じ部品のまま別の定義の変更に移ったときに、
// 前の定義の内容と版番号が残らないよう、id ごとに作り直す
export function EditDefinitionPage() {
  const raw = useParams().id
  return <EditDefinition key={raw} raw={raw} />
}

function EditDefinition({ raw }: { raw: string | undefined }) {
  const id = idFromParam(raw)
  const onSaved = useSaved()
  const detail = useQuery({
    queryKey: definitionKeys.detail(id ?? 0),
    queryFn: () => getDefinition(id ?? 0),
    enabled: id !== null,
  })
  // フォームの元にした内容。読み込んだときの 1 回だけ決め、裏で取り直しても変えない
  // （変えると、送る版番号が、見ていない内容のものになる）。「読み込み直す」で取り直す
  const [base, setBase] = useState<Detail | null>(null)
  // 読み込み直すたびに数を増やして、フォームを作り直す（入力を、読み込み直した内容にする）
  const [generation, setGeneration] = useState(0)
  if (base === null && detail.data && !detail.isFetching) setBase(detail.data)

  const update = useMutation({
    mutationFn: ({ version, input }: { version: number; input: DefinitionInput }) =>
      updateDefinition(id ?? 0, version, input),
    onSuccess: onSaved,
  })

  const reload = async () => {
    const r = await detail.refetch()
    if (r.isSuccess) {
      update.reset()
      setBase(r.data)
      setGeneration((g) => g + 1)
    }
  }

  if (id === null || (detail.isError && codeOf(detail.error) === 'NOT_FOUND')) return <DefinitionNotFound />
  if (base === null) {
    if (detail.isError && codeOf(detail.error) !== 'UNAUTHENTICATED') {
      return (
        <div role="alert" className="error">
          <p>{messageFor(codeOf(detail.error))}</p>
          <button type="button" onClick={() => detail.refetch()} disabled={detail.isFetching}>
            やり直す
          </button>
        </div>
      )
    }
    return detail.isError ? null : <p>読み込み中…</p>
  }
  // ほかの人の定義は直せない。表示へ移す
  if (!base.mine) return <Navigate to={`/definitions/${base.id}`} replace />

  return (
    <>
      <h1>定義を変更</h1>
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
        busy={update.isPending}
        error={update.error}
        onSubmit={(input) => update.mutate({ version: base.version, input })}
        onReload={() => void reload()}
      />
      <p>
        <Link to={`/definitions/${base.id}`}>やめる</Link>
      </p>
    </>
  )
}
