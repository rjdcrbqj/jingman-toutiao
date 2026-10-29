import type { SourceID, SourceResponse } from "@shared/types"
import { useQueries } from "@tanstack/react-query"
import { useRef } from "react"
import { readNewsSnapshot, writeNewsSnapshot } from "@shared/browser-news-cache"
import { myFetch } from "~/utils"

export function usePortalNews(ids: SourceID[]) {
  const manualRefresh = useRef(new Set<SourceID>())
  const queries = useQueries({
    queries: ids.map(id => ({
      queryKey: ["source", id],
      initialData: () => readNewsSnapshot(id),
      // Restored headlines render immediately but always revalidate on page load.
      initialDataUpdatedAt: 1,
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const response = await myFetch<SourceResponse>("/s", { query: { id, ...(manualRefresh.current.delete(id) ? { latest: true } : {}) }, signal })
        writeNewsSnapshot(response)
        return response
      },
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
