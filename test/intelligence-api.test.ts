import { createApp, toWebHandler } from "h3"
import { afterEach, describe, expect, it, vi } from "vitest"
import handler from "../server/api/intelligence.post"

vi.mock("../server/database/cache", () => ({
  getCacheTable: () => Promise.resolve({ getEntire: () => Promise.resolve([{ id: "policy", updated: Date.now(), items: [{ title: "跨境政策发布", url: "https://www.gov.cn/example.html" }] }]) }),
}))

const profile = { platforms: ["亚马逊"], countries: ["美国"], products: "家居", topics: "政策" }
function request(origin = "https://example.test") {
  return toWebHandler(createApp().use(handler))(new Request("https://example.test/api/intelligence", { method: "POST", headers: { "content-type": "application/json", "origin": origin, "host": "example.test" }, body: JSON.stringify(profile) }))
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
describe("intelligence API", () => {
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
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ id: "1", summary: "有政策", relevance: "可能相关", action: "查看原文" }, { id: "invented", summary: "x", relevance: "x", action: "x" }] }) } }] }), { status: 200 })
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
