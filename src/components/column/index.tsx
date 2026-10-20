import type { ColumnID } from "@shared/types"
import { Portal } from "~/components/portal"

export function Column({ id }: { id: ColumnID }) {
  return <Portal key={id} column={id} />
}
