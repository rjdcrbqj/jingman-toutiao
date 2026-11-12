import { createApp, toWebHandler } from "h3"
import { afterEach, describe, expect, it, vi } from "vitest"
import handler from "../server/api/intelligence.post"

vi.mock("../server/database/cache", () => ({
  getCacheTable: () => Promise.resolve({ getEntire: () => Promise.resolve([{ id: "policy", updated: Date.now(), items: Array.from({ length: 12 }, (_, i) => ({ title: `跨境政策发布${i}`, url: `https://www.gov.cn/example${i || ""}.html` })) }]) }),
}))

const details = { category: "平台政策", score: 8, scoreReason: "适用范围需核对", scope: "美国业务待核实", effectiveDate: "材料未说明" }
const profile = { platforms: ["亚马逊"], countries: ["美国"], products: "家居", topics: "政策" }
function request(origin = "https://example.test", count?: number, topic?: string) {
  return toWebHandler(createApp().use(handler))(new Request("https://example.test/api/intelligence", { method: "POST", headers: { "content-type": "application/json", "origin": origin, "host": "example.test" }, body: JSON.stringify({ ...profile, count, topic }) }))
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
describe("intelligence API", () => {
  it("uses the selected topic and excludes out-of-topic model results", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only-secret-at-least-thirty-two-characters")
    const mockFetch = vi.fn(async (_url: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(init.body as string)
      expect(messages[0].content).toContain("category 只能为 物流履约、费用变化")
      const { articles } = JSON.parse(messages[1].content)
      const items = articles.filter(({ id }: { id: string }) => id === "1" || id === "2").map(({ id }: { id: string }) => ({
        ...details,
        id,
        category: id === "1" ? "费用变化" : "平台政策",
        summary: "费用有变化",
        relevance: "可能影响美国站",
        action: "核对后台费率",
      }))
      return Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] })
    })
    vi.stubGlobal("fetch", mockFetch)
    expect((await request(undefined, 2, "unknown")).status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
    const response = await request(undefined, 2, "logistics")
    expect(response.status).toBe(200)
    const result = await response.json() as { items: { category: string }[] }
    expect(result.items.map(item => item.category)).toEqual(["费用变化"])
  })
  it.each([6, 3])("honors ten requested items even when the first batch returns %i", async (firstCount) => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only-secret-at-least-thirty-two-characters")
    const counts: number[] = []
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      const input = JSON.parse(body.messages[1].content)
      if (counts.length) expect(input.alreadySelected.length).toBeGreaterThan(0)
      counts.push(input.count)
      const items = input.articles.slice(0, counts.length === 1 ? firstCount : input.count).map((item: { id: string }) => ({ ...details, id: item.id, summary: "标题描述政策变化", relevance: "若业务适用需核对日期", action: "核对原文适用范围", importance: "high" }))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items }) } }] }))
    }))
    const response = await request(undefined, 10)
    expect(response.status).toBe(200)
    const result = await response.json() as { requestedCount: number, items: { url: string }[] }
    expect(result.requestedCount).toBe(10)
    expect(result.items).toHaveLength(10)
    expect(new Set(result.items.map((item: { url: string }) => item.url)).size).toBe(10)
    expect(counts).toEqual(firstCount === 6 ? [6, 4] : [6, 6, 1])
    expect((await request(undefined, 0)).status).toBe(400)
  })
  it("rejects a length-truncated response even if its JSON is parseable", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only-secret-at-least-thirty-two-characters")
    vi.stubGlobal("useDatabase", () => ({ prepare: () => ({ get: async () => ({ count: 1 }) }) }))
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "{\"items\":[]}" } }] }))))
    const response = await request()
    expect(response.status).toBe(502)
  })
  it("fails closed when the server key is missing or request origin differs", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "")
    expect((await request()).status).toBe(503)
    expect((await request("https://foreign.test")).status).toBe(403)
  })
  it("calls only the free router and retains only the source URL", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only-secret-at-least-thirty-two-characters")
    vi.stubGlobal("useDatabase", () => ({ prepare: () => ({ get: async () => ({ count: 1 }) }) }))
    const mockFetch = vi.fn(async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      expect(body.model).toBe("google/gemma-4-31b-it:free")
      expect(JSON.stringify(body)).not.toContain("test-only-secret")
      if (!JSON.parse(body.messages[1].content).articles.some((item: { id: string }) => item.id === "1")) return new Response(JSON.stringify({ choices: [{ message: { content: "{\"items\":[]}" } }] }))
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ ...details, id: "1", summary: "有政策", relevance: "可能相关", action: "查看原文" }, { id: "invented", summary: "x", relevance: "x", action: "x" }] }) } }] }), { status: 200 })
    })
    vi.stubGlobal("fetch", mockFetch)
    const response = await request()
    expect(response.status).toBe(200)
    const data = await response.json() as { items: { url: string }[] }
    expect(data.items).toHaveLength(1)
    expect(data.items[0].url).toBe("https://www.gov.cn/example.html")
  })
  it("allows repeated generation without consulting legacy quota counters", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only-secret-at-least-thirty-two-characters")
    const quotaDatabase = vi.fn(() => ({ prepare: () => ({ get: async () => undefined }) }))
    vi.stubGlobal("useDatabase", quotaDatabase)
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "{\"items\":[]}" } }] })))
    vi.stubGlobal("fetch", mockFetch)
    for (let i = 0; i < 5; i++) expect((await request()).status).toBe(200)
    expect(mockFetch).toHaveBeenCalledTimes(5)
    expect(quotaDatabase).not.toHaveBeenCalled()
  })
})
