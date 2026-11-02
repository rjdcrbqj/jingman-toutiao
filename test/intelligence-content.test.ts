import { afterEach, expect, it, vi } from "vitest"
import { enrichIntelligenceSource, extractIntelligenceText } from "../server/intelligence-content"
import { parseIntelligence } from "../shared/intelligence"

const source = { id: "1", title: "政策调整", source: "政策", date: "2026-11-02", url: "https://www.gov.cn/test.html" }
afterEach(() => vi.unstubAllGlobals())
it("extracts article text without navigation or scripts", () => {
  expect(extractIntelligenceText("<nav>广告</nav><article>适用美国<script>bad()</script><p>明天生效</p></article>")).toBe("适用美国明天生效")
})
it("marks excerpts only after a successful bounded HTML extraction", async () => {
  const fetcher = vi.fn(async () => new Response(`<article>${"正文材料。".repeat(50)}</article>`, { headers: { "content-type": "text/html" } }))
  vi.stubGlobal("fetch", fetcher)
  expect((await enrichIntelligenceSource(source)).evidence).toBe("excerpt")
  expect(fetcher.mock.calls[0]).toBeDefined()
})
it("never fetches arbitrary hosts and falls back on errors, redirects or non-article pages", async () => {
  const fetcher = vi.fn(async () => {
    throw new Error("redirect")
  })
  vi.stubGlobal("fetch", fetcher)
  expect(await enrichIntelligenceSource({ ...source, url: "http://127.0.0.1/" })).not.toHaveProperty("excerpt")
  expect(fetcher).not.toHaveBeenCalled()
  expect(await enrichIntelligenceSource(source)).toEqual(source)
  fetcher.mockImplementation(async () => new Response("<main>login</main>", { headers: { "content-type": "text/html" } }) as never)
  expect(await enrichIntelligenceSource(source)).toEqual(source)
})
it("merges only known candidate IDs and prevents duplicate reports", () => {
  const second = { ...source, id: "2", url: "https://www.amz123.com/kx/test" }
  const item = { id: "1", relatedIds: ["2", "fake"], summary: "政策变化", relevance: "影响所选业务", action: "核对政策原文", score: 8, scope: "美国", effectiveDate: "材料未说明" }
  const result = parseIntelligence(JSON.stringify({ items: [item, { ...item, id: "2" }] }), [source, second])
  expect(result).toHaveLength(1)
  expect(result[0].relatedSources).toEqual([second])
  expect(result[0].score).toBe(8)
})
