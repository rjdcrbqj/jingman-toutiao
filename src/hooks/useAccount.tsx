import type { ReactNode } from "react"
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { AccountClientController, PhonePurpose } from "@shared/account-client-state"
import { connectAccountLifecycle } from "@shared/account-lifecycle"
import { createBrowserAccountClient } from "~/account/client"

export type AccountDialog = "login" | "account" | "history" | null
function useAccountValue(controller: AccountClientController) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [dialog, openDialog] = useState<AccountDialog>(null)
  useEffect(() => {
    openDialog(null)
  }, [snapshot.user?.account.id])
  return useMemo(() => ({
    ...snapshot,
    dialog,
    openDialog,
    canLogin: !!snapshot.config?.enabled && (snapshot.config.methods.phone || snapshot.config.methods.wechat),
    sendOTP: controller.sendOTP,
    loginPhone: controller.loginPhone,
    bindPhone: controller.bindPhone,
    startWechat: async (purpose: PhonePurpose = "login", generation = snapshot.generation) => {
      window.location.assign(await controller.startWechat(purpose, generation))
    },
    logout: controller.logout,
    updatePreferences: controller.updatePreferences,
    importGuest: controller.importGuest,
    retry: controller.retry,
    refreshSession: controller.refreshSession,
    recordReading: controller.recordReading,
    loadHistory: controller.loadHistory,
    deleteHistory: controller.deleteHistory,
  }), [snapshot, dialog, controller])
}
type AccountContextValue = ReturnType<typeof useAccountValue>
const AccountContext = createContext<AccountContextValue | null>(null)

export function AccountProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [controller] = useState(() => createBrowserAccountClient(() => {
    queryClient.removeQueries({ predicate: query => query.queryKey[0] === "account" })
  }))
  const value = useAccountValue(controller)
  useEffect(() => {
    const disconnect = connectAccountLifecycle(controller, window, document)
    void controller.initialize()
    return () => {
      disconnect()
      controller.dispose()
    }
  }, [controller])
  return <AccountContext value={value}>{children}</AccountContext>
}

export function useAccount() {
  const account = useContext(AccountContext)
  if (!account) throw new Error("useAccount requires AccountProvider")
  return account
}
