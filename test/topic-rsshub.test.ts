import { expect, it, vi } from "vitest"
import { createSearchService } from "../server/search/service"

it("retired RSSHub routes reject requests before cache, quota or upstream access", async () => {
  const fetchPage = vi.fn()
  const getCache = vi.fn()
  const search = createSearchService({ secret: "test", now: Date.now, fetchPage, getCache, setCache: async () => {}, takeQuota: async () => true })
  for (const platform of ["weibo", "baidu", "tieba"]) await expect(search({ platform, q: "跨境", period: "7d", sort: "latest" }, "client")).rejects.toMatchObject({ statusCode: 400 })
  expect(fetchPage).not.toHaveBeenCalled()
  expect(getCache).not.toHaveBeenCalled()
})
