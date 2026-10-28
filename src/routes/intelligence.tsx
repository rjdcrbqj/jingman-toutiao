import { createFileRoute } from "@tanstack/react-router"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/intelligence")({ component: () => <Portal key="intelligence" column="hottest" directory="intelligence" /> })
