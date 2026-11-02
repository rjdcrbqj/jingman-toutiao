import { createApp, toWebHandler } from "h3"
import { afterEach, expect, it, vi } from "vitest"
import handler from "../server/api/tools/exchange.get"

vi.mock("../server/database/cache", () => ({ getCacheTable: async () => undefined }))
const request = (query: string) => toWebHandler(createApp().use(handler))(new Request(`https://example.test/api/tools/exchange${query}`))
afterEach(() => vi.unstubAllGlobals())
it("rejects unsupported kinds before fetching an arbitrary URL", async () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  expect((await request("?kind=https://example.test")).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})
it("serves parsed reference data and allows public caching", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ result: "success", base_code: "CNY", rates: { CNY: 1, USD: 0.14, JPY: 20 }, time_last_update_unix: 1793577600, time_next_update_unix: 1793664000 }))))
  const response = await request("?kind=reference")
  expect(response.status).toBe(200)
  expect(response.headers.get("cache-control")).toContain("max-age=60")
  const value = await response.json() as { data: { rates: { CNY: number } } }
  expect(value.data.rates.CNY).toBe(1)
})
it("returns a noncacheable error when both source and cache are unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("network failure")
  }))
  const response = await request("?kind=bank")
  expect(response.status).toBe(502)
  expect(response.headers.get("cache-control")).toBe("no-store")
})
