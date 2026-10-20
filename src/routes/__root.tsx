import "~/styles/globals.css"
import "virtual:uno.css"
import { Navigate, Outlet, createRootRouteWithContext } from "@tanstack/react-router"
import type { QueryClient } from "@tanstack/react-query"
import { Toast } from "~/components/common/toast"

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
