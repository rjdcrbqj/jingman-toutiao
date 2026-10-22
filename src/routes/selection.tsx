import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/selection")({
  component: () => <Portal key="selection" column="hottest" directory="platforms" />,
})
