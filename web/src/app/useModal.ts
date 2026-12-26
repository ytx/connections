import { useCallback, useEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'

// 図のページの上に開くモーダル（設計書 5.14）。開閉は URL の ?m= に持つ
export type ModalState =
  | { kind: 'places' }
  | { kind: 'settings' }
  | { kind: 'def-new' }
  | { kind: 'def'; id: number }
  | { kind: 'def-edit'; id: number }
  | { kind: 'def-merge'; id: number }

const PARAM = 'm'
// open で開いた履歴の印（location.state）。この印があれば、close は 1 つ戻る
const OPENED = 'cxModal'

// ?m= の値を読む。知らない値・読めない値は null（id は正の整数だけ。先頭の 0、指数、小数は読まない）
export function parseModal(value: string | null): ModalState | null {
  if (value === 'places' || value === 'settings' || value === 'def-new') return { kind: value }
  const m = /^(def|def-edit|def-merge):([1-9][0-9]*)$/.exec(value ?? '')
  if (!m) return null
  const id = Number(m[2])
  if (!Number.isSafeInteger(id)) return null
  return { kind: m[1] as 'def' | 'def-edit' | 'def-merge', id }
}

export function formatModal(m: ModalState): string {
  return 'id' in m ? `${m.kind}:${m.id}` : m.kind
}

// 検索の値を、: をそのままにして書く（?m=def:12 を読みやすく）
function searchOf(params: URLSearchParams): string {
  const s = params.toString().replace(/%3A/gi, ':')
  return s ? `?${s}` : ''
}

export function useModal() {
  const location = useLocation()
  const navigate = useNavigate()
  const raw = new URLSearchParams(location.search).get(PARAM)
  const current = useMemo(() => parseModal(raw), [raw])

  // ?m= を替えた URL（ほかの検索の値と、# は残す）
  const urlWith = useCallback(
    (m: ModalState | null) => {
      const params = new URLSearchParams(location.search)
      if (m) params.set(PARAM, formatModal(m))
      else params.delete(PARAM)
      return location.pathname + searchOf(params) + location.hash
    },
    [location.pathname, location.search, location.hash],
  )

  // 知らない値は、無いものとして外す（履歴は足さない）
  useEffect(() => {
    if (raw !== null && current === null) void navigate(urlWith(null), { replace: true, state: location.state })
  }, [raw, current, navigate, urlWith, location.state])

  const opened = (location.state as Record<string, unknown> | null)?.[OPENED] === true

  // 開く。閉じているときは履歴を 1 つ足す（ブラウザの「戻る」で閉じる）。
  // 開いているときは置き換える（2 つ重ねない。閉じると、最初に開く前に戻る）
  const open = useCallback(
    (m: ModalState) => {
      if (current) void navigate(urlWith(m), { replace: true, state: location.state })
      else void navigate(urlWith(m), { state: { [OPENED]: true } })
    },
    [current, navigate, urlWith, location.state],
  )

  // 閉じる。open で開いたなら、開く前の履歴へ戻る。URL を直接開いたなら、?m= を外して置き換える（どちらも履歴を足さない）
  const close = useCallback(() => {
    if (opened) void navigate(-1)
    else void navigate(urlWith(null), { replace: true, state: location.state })
  }, [opened, navigate, urlWith, location.state])

  const hrefFor = useCallback((m: ModalState) => urlWith(m), [urlWith])

  return { current, open, close, hrefFor }
}
