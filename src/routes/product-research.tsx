import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/product-research")({
  component: () => <Portal key="product-research" column="hottest" directory="research" />,
})
