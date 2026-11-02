import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/tools")({ component: () => <Portal key="tools" column="hottest" directory="tools" /> })
