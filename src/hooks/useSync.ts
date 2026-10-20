import { ColumnRestoration } from "@shared/account-client-state"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useAtom } from "jotai"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { useAccount } from "./useAccount"
import { primitiveMetadataAtom } from "~/atoms/primitiveMetadataAtom"

/** Bridges existing focus controls and route navigation to the single account owner. */
export function useSync() {
  const account = useAccount()
  const [metadata, setMetadata] = useAtom(primitiveMetadataAtom)
  const handled = useRef(metadata)
  const navigate = useNavigate()
  const pathname = useRouterState({ select: state => state.location.pathname })
  const [restoration] = useState(() => new ColumnRestoration(pathname))

  // Run before cloud display hydration, so a user's same-render toggle is not lost.
  useLayoutEffect(() => {
    if (handled.current !== metadata) {
      handled.current = metadata
      if (metadata.action === "manual") void account.updatePreferences({ focus: metadata.data.focus })
    }
  }, [metadata, account.updatePreferences])
  useEffect(() => {
    const focus = account.preferences.focus
    if (metadata.data.focus.join("\0") !== focus.join("\0")) {
      setMetadata({ ...metadata, action: "sync", updatedTime: Date.now(), data: { ...metadata.data, focus } })
    }
  }, [account.preferences.focus, metadata, setMetadata])

  useEffect(() => {
    const decision = restoration.update(pathname, account.status === "authenticated" || account.status === "guest", account.preferences.column)
    if (decision.restore) void navigate({ to: "/c/$column", params: { column: decision.restore }, replace: true })
    if (decision.save) void account.updatePreferences({ column: decision.save })
  }, [pathname, account.status, account.preferences.column, account.updatePreferences, navigate, restoration])
}
