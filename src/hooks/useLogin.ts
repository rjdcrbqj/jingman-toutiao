import { useCallback } from "react"
import { useAccount } from "./useAccount"

/** Compatibility adapter for the existing menu; all identity comes from Cookie sessions. */
export function useLogin() {
  const account = useAccount()
  const login = useCallback(() => account.openDialog("login"), [account.openDialog])
  return {
    loggedIn: !!account.user,
    userInfo: { name: account.user?.identities[0]?.label, avatar: undefined as string | undefined },
    enableLogin: !!account.user || account.canLogin,
    logout: account.logout,
    login,
  }
}
