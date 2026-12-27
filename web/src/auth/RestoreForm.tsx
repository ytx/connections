import { useMutation } from '@tanstack/react-query'
import { useId, useState, type ChangeEvent, type FormEvent } from 'react'
import { messageFor, restoreAccount, type User } from '../api/session'
import { codeOf } from '../app/queryClient'
import { useBusy } from '../app/useBusy'

type Props = {
  // 復元できたとき（このブラウザは、その利用者になった）
  onRestored: (user: User) => void
  onCancel: () => void
}

// 復元の欄（設計書 5.16）。復元用のキーのファイル（connections-key.txt）を選ぶか、キーの文字を貼る。
// ファイルを選ぶと、中身を貼る欄に入れる（送るのは、貼る欄の文字。前後の空白と改行は取る）。
// 案内の画面と、設定の画面で使う
export default function RestoreForm({ onRestored, onCancel }: Props) {
  const fileId = useId()
  const pasteId = useId()
  const [text, setText] = useState('')
  const [fileError, setFileError] = useState(false)
  const sending = useBusy()
  const restore = useMutation({ mutationFn: (key: string) => restoreAccount(key), onSuccess: (user) => onRestored(user) })

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFileError(false)
    file.text().then(
      (body) => setText(body.trim()),
      () => setFileError(true),
    )
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void sending.run(() => restore.mutateAsync(text.trim()))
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
          ファイルを読めませんでした
        </p>
      )}
      <label htmlFor={fileId}>復元用のキーのファイル</label>
      <input id={fileId} type="file" accept=".txt,text/plain" onChange={onFile} />
      <label htmlFor={pasteId}>復元用のキーを貼る</label>
      <textarea id={pasteId} rows={2} spellCheck={false} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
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
