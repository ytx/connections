import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiFailure, apiFetch } from '../api/client'
import { messageFor } from '../api/session'
import { markSignedOut } from '../app/queryClient'
import { meKey } from '../app/useMe'
import { useModal } from '../app/useModal'
import { emptyForm, newPort, type FormState, type PortRow } from './form'
import { PORT_SHAPES } from './portShapes'
import { DIRECTIONS, GENDERS, KINDS, type Direction, type Kind } from './types'

// Claude に、定義の下書きを作ってもらう（設計書 5.17）。API を呼び、答えを登録の画面の形（FormState）に直す。
// 一覧の上の入力の「作る」の行から、登録のモーダル（?m=def-new）を、履歴の state（DEF_DRAFT）に下書きを入れて開く

export type DraftReason = 'unknown' | 'refused' | 'failed' | 'limit' | 'off'
export type DraftResult = { draft: FormState | null; reason?: DraftReason }

// 登録のモーダルへ渡す値の、履歴の state のキー。URL には入れない（読み込み直すと、空の登録になる）
export const DEF_DRAFT = 'DEF_DRAFT'
// 定義の画面へ渡す、置けなかった理由の文の、履歴の state のキー
export const DEF_NOTICE = 'DEF_NOTICE'

// 登録のモーダルへ渡す値。notice は、モーダルの上に出す 1 文（無ければ null）。place が真なら、保存の後に、いまの図に置く
export type DraftState = { form: FormState; notice: string | null; place: boolean }

export const DRAFT_NOTICE = 'Claude が作った下書きです。ポートの数と規格を、確かめてください'
// 下書きが無かった理由の 1 文
export const REASON_TEXT: Record<DraftReason, string> = {
  unknown: 'Claude は、この製品を知りませんでした',
  refused: 'Claude は、この文には答えませんでした',
  failed: 'Claude に尋ねられませんでした',
  limit: '今日は、これ以上、Claude に尋ねられません',
  off: 'Claude に作ってもらうことは、いまは使えません',
}

// サーバの上限（DraftMaker と同じ。下書きのポートは 40 個まで）
const MAX_PORTS = 40
const ANSWERED = ['unknown', 'refused', 'failed'] as const

type Loose = Record<string, unknown>
const recordOf = (v: unknown): Loose | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : null)
const textOf = (v: unknown): string => (typeof v === 'string' ? v : '')

// 下書きの答えを、登録の画面の形にする。サーバが登録の検査を通しているが、画面でも、知らない種類は既定に、文字でない項目は空にし、
// 知らない形・オスメス・向きのポートは捨てる。
// 製品名と型番が両方とも空なら、製品名に入力の文を入れる（そのまま保存すると「型番か製品名の、どちらかを入れてください」になるため）
function toForm(raw: unknown, text: string): FormState | null {
  const d = recordOf(raw)
  if (d === null) return null
  const kind = KINDS.find((k) => k === d.kind) ?? ('device' satisfies Kind)
  const ports: PortRow[] = []
  for (const item of Array.isArray(d.ports) ? d.ports : []) {
    const p = recordOf(item)
    if (p === null) continue
    if (ports.length === MAX_PORTS) break
    const direction: Direction | undefined = DIRECTIONS.find((x) => x === p.direction)
    const shape = PORT_SHAPES.find((x) => x.code === p.shape)?.code
    const gender = GENDERS.find((x) => x === p.gender)
    if (direction === undefined || shape === undefined || gender === undefined) continue
    ports.push({ ...newPort(), label: textOf(p.label), shape, gender, standard: textOf(p.standard), direction })
  }
  const model = textOf(d.model)
  const name = textOf(d.name)
  return {
    ...emptyForm(),
    kind,
    maker: textOf(d.maker),
    model,
    name: name.trim() === '' && model.trim() === '' ? text : name,
    ports,
  }
}

// 入力の文から、下書きを作ってもらう。429（回数の上限）と 409（使えない）も、誤りにせず reason で返す。ほかの誤りは投げる
export async function requestDraft(text: string): Promise<DraftResult> {
  let body: unknown
  try {
    body = await apiFetch<unknown>('/definitions/draft', { method: 'POST', body: { text } })
  } catch (e) {
    const code = e instanceof ApiFailure ? e.error.code : ''
    if (code === 'DRAFT_LIMIT') return { draft: null, reason: 'limit' }
    if (code === 'DRAFT_AI_OFF') return { draft: null, reason: 'off' }
    throw e
  }
  const b = recordOf(body)
  if (b?.draft === null) return { draft: null, reason: ANSWERED.find((r) => r === b.reason) ?? 'failed' }
  const form = toForm(b?.draft, text)
  return form === null ? { draft: null, reason: 'failed' } : { draft: form }
}

// 履歴の state から、登録のモーダルへ渡す値を読む。無い・形が違えば null
export function readDraftState(state: unknown): DraftState | null {
  const v = recordOf(recordOf(state)?.[DEF_DRAFT])
  const form = recordOf(v?.form)
  if (v === null || form === null || !Array.isArray(form.ports) || typeof form.name !== 'string') return null
  if (!(typeof v.notice === 'string' || v.notice === null) || typeof v.place !== 'boolean') return null
  return { form: form as FormState, notice: v.notice, place: v.place }
}

// 履歴の state の key の値を、最初に描いたときに 1 回だけ読み、state からは消す（読み込み直しや、後でほかのモーダルへ移ったときに、また使わない）。
// 消すのは、その key だけ（モーダルを開いた印などは残す）
export function useTakenState(key: string): unknown {
  const location = useLocation()
  const navigate = useNavigate()
  const held = recordOf(location.state)
  const [value] = useState(() => held?.[key])
  const present = held !== null && key in held
  useEffect(() => {
    if (!present) return
    const rest: Loose = {}
    for (const [k, v] of Object.entries(held)) if (k !== key) rest[k] = v
    void navigate(location.pathname + location.search + location.hash, { replace: true, state: rest })
  }, [present, held, key, navigate, location.pathname, location.search, location.hash])
  return value
}

// 「作る」の行を選んだときの道。自分で作る（self）は、製品名に入力の文を入れた登録のモーダルを、すぐ開く。
// Claude に作ってもらう（ai）は、答えを待ってから開く（下書きと知らせ、または、製品名だけと理由の 1 文）。
// 待っている間に、場所や図を替えた・モーダルを開いた（URL か履歴が変わった）・部品が無くなった・入力を打ち直した（signal が止められた）
// ときは、答えを捨てる（開かない。要求は止めない。サーバは数えたまま）。
// 回数の上限（limit）と、使えない（off）の後は、me を取り直す（「Claude に作ってもらう」の行を出さなくする）
export function useCreateDefinition(): (text: string, how: 'ai' | 'self', signal?: AbortSignal) => Promise<void> {
  const { open } = useModal()
  const client = useQueryClient()
  const location = useLocation()
  // いまの場所（移るたびに新しい値。部品が無くなったら null）
  const here = useRef<object | null>(location)
  useEffect(() => {
    here.current = location
  })
  useEffect(
    () => () => {
      here.current = null
    },
    [],
  )

  return async (text, how, signal) => {
    const show = (form: FormState, notice: string | null) => {
      const value: DraftState = { form, notice, place: true }
      open({ kind: 'def-new' }, undefined, { [DEF_DRAFT]: value })
    }
    const named = (): FormState => ({ ...emptyForm(), name: text })
    if (how === 'self') return show(named(), null)
    const at = here.current
    let result: DraftResult
    // 失敗の道で、理由の文に替えて出す文（WAF に止められたときは、言い回しを変えての文）
    let failedText: string | null = null
    try {
      result = await requestDraft(text)
    } catch (e) {
      const code = e instanceof ApiFailure ? e.error.code : ''
      if (code === 'UNAUTHENTICATED') {
        markSignedOut(client)
        return
      }
      if (code === 'BLOCKED') failedText = messageFor('BLOCKED')
      result = { draft: null, reason: 'failed' }
    }
    if (result.reason === 'limit' || result.reason === 'off') void client.invalidateQueries({ queryKey: meKey })
    if (at === null || here.current !== at || signal?.aborted) return
    show(result.draft ?? named(), result.draft ? DRAFT_NOTICE : (failedText ?? REASON_TEXT[result.reason ?? 'failed']))
  }
}
