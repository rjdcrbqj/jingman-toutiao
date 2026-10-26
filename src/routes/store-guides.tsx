import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/store-guides")({
  component: () => <Portal key="store-guides" column="hottest" directory="guides" />,
})
