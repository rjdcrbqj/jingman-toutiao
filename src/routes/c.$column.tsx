import { createFileRoute, redirect } from "@tanstack/react-router"
import type { ColumnID } from "@shared/types"
import { columns } from "@shared/metadata"
import { Column } from "~/components/column"

export const Route = createFileRoute("/c/$column")({
  component: SectionComponent,
  beforeLoad: ({ params }) => {
    if (params.column === "china") throw redirect({ to: "/", replace: true })
  },
  params: {
    parse: (params) => {
      const column = (Object.keys(columns) as ColumnID[]).find(x => x === params.column.toLowerCase())
      if (!column) throw new Error(`"${params.column}" is not a valid column.`)
      return {
        column,
      }
    },
    stringify: params => params,
  },
  onError: (error) => {
    if (error?.routerCode === "PARSE_PARAMS") {
      throw redirect({ to: "/" })
    }
  },
})

function SectionComponent() {
  const { column } = Route.useParams()
  return <Column id={column as ColumnID} />
}
