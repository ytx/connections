import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { messageFor, restoreAccount, type User } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'

type Props = {
  // 復元できたとき（このブラウザは、その利用者になった）
  onRestored: (user: User) => void
  onCancel: () => void
  // 開いたときに、最初の欄（ファイル）へ焦点を移す。既定は移す
  autoFocus?: boolean
}

// 復元用のキーのファイルの大きさの上限（キーは 1 行、50 文字ほど）
const MAX_FILE_BYTES = 1024
// 改行・タブ・復帰のほかの制御文字（文字でないファイル）
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
const NOT_KEY_FILE = '復元用のキーのファイルではありません'

// 復元の欄（設計書 5.16）。復元用のキーのファイル（connections-key.txt）を選ぶか、キーの文字を貼る。
// ファイルを選ぶと、中身を貼る欄に入れる（送るのは、貼る欄の文字。前後の空白と改行は取る）。
// 案内の画面と、設定の画面で使う
export default function RestoreForm({ onRestored, onCancel, autoFocus = true }: Props) {
  const fileId = useId()
  const pasteId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [fileError, setFileError] = useState<string | null>(null)
  // いちばん新しく選んだファイルの番号（読み終える前に選び直したら、古いほうの結果は捨てる）
  const picked = useRef(0)
  // 送るキーは、問い合わせの覚え（mutation の variables）に残さないよう、ここに置いて渡さない
  const sendingKey = useRef('')
  const sending = useBusy()
  const restore = useMutation({
    mutationFn: () => restoreAccount(sendingKey.current),
    onSuccess: (user) => onRestored(user),
    onSettled: () => {
      sendingKey.current = ''
    },
  })

  useEffect(() => {
    if (autoFocus) fileInput.current?.focus()
  }, [autoFocus])

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // 同じファイルを、もう一度選べるように
    e.target.value = ''
    if (!file) return
    const n = ++picked.current
    setFileError(null)
    if (file.size > MAX_FILE_BYTES) {
      setFileError(NOT_KEY_FILE)
      return
    }
    file.text().then(
      (body) => {
        if (n !== picked.current) return
        if (CONTROL.test(body)) setFileError(NOT_KEY_FILE)
        else setText(body.trim())
      },
      () => {
        if (n === picked.current) setFileError('ファイルを読めませんでした')
      },
    )
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void sending.run(() => {
      sendingKey.current = text.trim()
      return restore.mutateAsync()
    })
  }
  const busy = sending.busy

  return (
    <form className="restore-form" onSubmit={submit}>
      {restore.isError && !busy && (
        <p role="alert" className="error">
          {messageFor(codeOf(restore.error))}
        </p>
      )}
      {fileError && (
        <p role="alert" className="error">
          {fileError}
        </p>
      )}
      <label htmlFor={fileId}>復元用のキーのファイル</label>
      <input id={fileId} ref={fileInput} type="file" accept=".txt,text/plain" onChange={onFile} />
      <label htmlFor={pasteId}>復元用のキーを貼る</label>
      <textarea
        id={pasteId}
        rows={2}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          // 打ち始めたら、ファイルの誤りは消す
          setFileError(null)
        }}
      />
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={busy || undefined}>
          復元する
        </button>
        <button type="button" onClick={() => !busy && onCancel()} aria-disabled={busy || undefined}>
          やめる
        </button>
      </div>
    </form>
  )
}
