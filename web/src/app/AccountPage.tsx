import Account from '../auth/Account'

// アカウントのページ（名前、メールアドレス、画像、ログアウト、退会）。中身は、設定のモーダルと同じ部品
export default function AccountPage() {
  return (
    <>
      <h1>アカウント</h1>
      <Account signOutButton />
    </>
  )
}
