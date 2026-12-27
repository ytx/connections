import { useCallback, useEffect, useRef, useState } from 'react'
import { codeOf } from '../app/queryClient'
import { askReview, listAllPending, type AskResult } from './api'

// 失敗（failed）が、この回数だけ続いたら止める
const FAILS_TO_STOP = 3

// lastError の値。サーバの誤りのコード（REVIEW_AI_LIMIT、NETWORK など）か、失敗が続いたことの印
export const FAILED_IN_A_ROW = 'FAILED_IN_A_ROW'

type Options = {
  // 1 件を確かめる（テストで差し替える。本物の Claude を呼ばないため）
  ask?: (id: number) => Promise<AskResult>
  // 確認待ちの id を、古い順に読む
  load?: () => Promise<number[]>
  // 終わった・止まったとき（一覧を取り直す）
  onFinish?: () => void
}

// 飛ばして次へ進む誤り（その 1 件が、確認待ちでなくなった・消えた）
const SKIP = new Set(['NOT_PENDING', 'NOT_FOUND'])

// 「まとめて確認する」（設計書 5.16「管理の画面」）。確認待ちを、古い順に、1 件ずつ ask する
// （前の答えを待ってから次を送る。並べて送らない。1 件に 25 秒かかりうる）。
// - stop：いま送っている 1 件の答えを待ってから止まる（途中で捨てない。捨てると、サーバは書くが、画面は知らない）
// - 失敗（failed）が 3 回続いたら止める（lastError は FAILED_IN_A_ROW）。回数の上限（429 REVIEW_AI_LIMIT）も止める
// - 確認待ちでなくなった（409 NOT_PENDING）・消えた（404）は、飛ばして次へ。ほかの誤りは止める（lastError はそのコード）
// - 同じ回の中で、同じ定義を 2 度送らない（failed の定義は確認待ちに残るため。送った id を覚える）
// - 外したら（モーダルを閉じたら）止まる（いまの 1 件の答えの後、次を送らない）
export function useAskAll({ ask = askReview, load = listAllPending, onFinish }: Options = {}) {
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const [lastError, setLastError] = useState<string | null>(null)
  // 止める印（描き直しを待たずに、ループが読む）と、動いているかの印（2 度目の start を止める）
  const stopRef = useRef(false)
  const runningRef = useRef(false)
  const mounted = useRef(true)
  // いまの値を、ループの中から読む
  const latest = useRef({ ask, load, onFinish })
  useEffect(() => {
    latest.current = { ask, load, onFinish }
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopRef.current = true
    }
  }, [])

  const start = useCallback(async () => {
    if (runningRef.current) return
    runningRef.current = true
    stopRef.current = false
    setRunning(true)
    setStopping(false)
    setDone(0)
    setTotal(0)
    setLastError(null)
    let error: string | null = null
    try {
      const ids = [...new Set(await latest.current.load())]
      if (!mounted.current) return
      setTotal(ids.length)
      const sent = new Set<number>()
      let fails = 0
      let count = 0
      for (const id of ids) {
        if (stopRef.current) break
        if (sent.has(id)) continue
        sent.add(id)
        try {
          const r = await latest.current.ask(id)
          fails = r.result === 'failed' ? fails + 1 : 0
        } catch (e) {
          const code = codeOf(e)
          if (!SKIP.has(code)) {
            error = code
            break
          }
        }
        count += 1
        if (mounted.current) setDone(count)
        if (fails >= FAILS_TO_STOP) {
          error = FAILED_IN_A_ROW
          break
        }
      }
    } catch (e) {
      error = codeOf(e)
    } finally {
      runningRef.current = false
      if (mounted.current) {
        setLastError(error)
        setRunning(false)
        setStopping(false)
        latest.current.onFinish?.()
      }
    }
  }, [])

  const stop = useCallback(() => {
    if (!runningRef.current) return
    stopRef.current = true
    setStopping(true)
  }, [])

  return { running, stopping, done, total, lastError, start, stop }
}
