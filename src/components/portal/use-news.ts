import type { SourceID, SourceResponse } from "@shared/types"
import { useQueries } from "@tanstack/react-query"
import { useRef } from "react"
import { myFetch } from "~/utils"

export function usePortalNews(ids: SourceID[]) {
  const manualRefresh = useRef(new Set<SourceID>())
  const queries = useQueries({
    queries: ids.map(id => ({
      queryKey: ["source", id],
      queryFn: ({ signal }: { signal: AbortSignal }) => myFetch<SourceResponse>("/s", { query: { id, ...(manualRefresh.current.delete(id) ? { latest: true } : {}) }, signal }),
      staleTime: 5 * 60 * 1000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  })
  const byId = new Map(ids.map((id, index) => [id, queries[index]]))
  const refreshSource = (id: SourceID) => {
    const query = byId.get(id)
    if (!query) return
    manualRefresh.current.add(id)
    return query.refetch()
  }
  return {
    byId,
    refreshing: queries.some(query => query.isFetching),
    refreshSource,
    refresh: () => Promise.allSettled(ids.map(refreshSource)),
  }
}
