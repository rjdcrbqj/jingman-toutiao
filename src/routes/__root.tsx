import "~/styles/globals.css"
import "virtual:uno.css"
import { Navigate, Outlet, createRootRouteWithContext } from "@tanstack/react-router"
import type { QueryClient } from "@tanstack/react-query"
import { Toast } from "~/components/common/toast"
import { AccountProvider } from "~/hooks/useAccount"

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
})

function NotFoundComponent() {
  return <Navigate to="/" replace />
}

function RootComponent() {
  return <AccountProvider><RootContent /></AccountProvider>
}

function RootContent() {
  useOnReload()
  useSync()
  usePWA()
  return (
    <>
      <Outlet />
      <Toast />
    </>
  )
}
