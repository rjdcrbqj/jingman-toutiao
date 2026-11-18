import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/amazon-rankings")({
  component: () => <Portal key="amazon-rankings" column="hottest" directory="research" amazonRankings />,
})
