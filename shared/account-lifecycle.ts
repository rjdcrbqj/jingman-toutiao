import type { AccountClientController } from "./account-client-state"

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">
interface Channel {
  postMessage: (message: string) => void
  close: () => void
  // Browsers and Node expose different MessageEvent declarations; only data is consumed.
  onmessage: unknown
}

/** Notification is only a refresh hint; the server checks each request's identity. */
export function connectAccountLifecycle(
  controller: AccountClientController,
  windowTarget: Target,
  documentTarget: Target & { readonly visibilityState: string },
  openChannel: () => Channel = () => new BroadcastChannel("jingman-account-identity"),
) {
  let channel: Channel | undefined
  let disposed = false
  let refreshing: Promise<void> | undefined
  const refresh = () => {
    if (!disposed && !refreshing) {
      refreshing = controller.reconfirmSession().finally(() => {
        refreshing = undefined
      })
    }
  }
  const visible = () => {
    if (documentTarget.visibilityState === "visible") refresh()
  }
  const message = (event: unknown) => {
    if ((event as { data?: unknown })?.data === "identity-changed") refresh()
  }
  try {
    channel = openChannel()
    channel.onmessage = message
  } catch { /* Some private browsers disable channels; request guards still apply. */ }
  const unsubscribe = controller.onIdentityChange(() => {
    try {
      channel?.postMessage("identity-changed")
    } catch { /* Resume signals and server checks remain available. */ }
  })
  windowTarget.addEventListener("focus", refresh)
  windowTarget.addEventListener("pageshow", refresh)
  documentTarget.addEventListener("visibilitychange", visible)
  return () => {
    disposed = true
    unsubscribe()
    windowTarget.removeEventListener("focus", refresh)
    windowTarget.removeEventListener("pageshow", refresh)
    documentTarget.removeEventListener("visibilitychange", visible)
    if (channel) channel.onmessage = null
    channel?.close()
  }
}
