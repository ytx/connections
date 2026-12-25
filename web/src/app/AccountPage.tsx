import { deleteAccount, messageFor, signOut } from '../api/session'
import Account from '../auth/Account'
import { codeOf } from './queryClient'
import { useLeave } from './useLeave'
import { useMe } from './useMe'

// アカウントのページ（名前、メールアドレス、画像、ログアウト、退会）
export default function AccountPage() {
  const user = useMe().data?.user
  // ログアウトと退会は、同じ後始末（useLeave）
  const leave = useLeave()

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
