import { createFileRoute } from "@tanstack/react-router"
import { commercePlatforms } from "@shared/commerce"
import type { CommercePlatform } from "@shared/commerce"
import { Portal } from "~/components/portal"

export const Route = createFileRoute("/selection")({
  validateSearch: (input: Record<string, unknown>): { platform?: CommercePlatform } => {
    const selected = commercePlatforms.find(item => item.id === input.platform)
    return selected ? { platform: selected.id } : {}
  },
  component: () => <Portal key="selection" column="hottest" directory="platforms" />,
})
