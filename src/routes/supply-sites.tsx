import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/supply-sites")({
  component: () => <Portal key="supply-sites" column="hottest" directory="supplies" />,
})
