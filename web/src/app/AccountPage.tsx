import { useMutation, useQueryClient } from '@tanstack/react-query'
import { deleteAccount, messageFor, signOut } from '../api/session'
import Account from '../auth/Account'
import { disableGoogleAutoSelect } from '../auth/google'
import { codeOf, markSignedOut } from './queryClient'
import { useMe } from './useMe'

// アカウントのページ（名前、メールアドレス、画像、ログアウト、退会）
export default function AccountPage() {
  const client = useQueryClient()
  const user = useMe().data?.user
  // ログアウトと退会は、同じ後始末。前の利用者のデータは、App が捨てる
  const leave = useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => {
      disableGoogleAutoSelect()
      markSignedOut(client)
    },
  })

  if (!user) return null
  const failed = leave.error && codeOf(leave.error) !== 'UNAUTHENTICATED'

  return (
    <>
      <h1>アカウント</h1>
      {failed && (
        <p role="alert" className="error">
          {messageFor(codeOf(leave.error))}
        </p>
      )}
      <Account
        user={user}
        busy={leave.isPending}
        onSignOut={() => leave.mutate(signOut)}
        onDelete={() => leave.mutate(deleteAccount)}
      />
    </>
  )
}
