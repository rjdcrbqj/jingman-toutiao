import { createApp, toWebHandler } from "h3"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import handler from "../server/api/s/index"
import entire from "../server/api/s/entire.post"

const mocks = vi.hoisted(() => ({ get: vi.fn(), getEntire: vi.fn(), set: vi.fn(), fetch: vi.fn() }))
vi.mock("../server/getters", () => ({ getters: { amz123: mocks.fetch, weibo: mocks.fetch } }))
vi.mock("../server/database/cache", () => ({ getCacheTable: async () => ({ get: mocks.get, getEntire: mocks.getEntire, set: mocks.set }) }))
const now = 1793240000000
const items = [{ id: "one", title: "跨境资讯", url: "https://example.com/one" }]
const request = (id = "amz123") => toWebHandler(createApp().use(handler))(new Request(`https://example.test/api/s?id=${id}`))
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(now)
  mocks.get.mockReset()
  mocks.set.mockReset()
  mocks.fetch.mockReset()
  mocks.fetch.mockResolvedValue(items)
})
afterEach(() => vi.restoreAllMocks())
it("bulk cache keeps stored timestamps and drops retired IDs", async () => {
  mocks.getEntire.mockResolvedValue([{ id: "amz123", updated: now - 1000, items }])
  const response = await toWebHandler(createApp().use(entire))(new Request("https://example.test/api/s/entire", { method: "POST", body: JSON.stringify({ sources: ["weibo", "amz123"] }), headers: { "Content-Type": "application/json" } }))
  expect(await response.json()).toEqual([{ id: "amz123", status: "cache", updatedTime: now - 1000, items }])
  expect(mocks.getEntire).toHaveBeenCalledWith(["amz123"])
})
it("returns actual cache time inside the source interval without fetching upstream", async () => {
  mocks.get.mockResolvedValue({ updated: now - 1000, items })
  const response = await request()
  expect(await response.json()).toMatchObject({ status: "cache", updatedTime: now - 1000 })
  expect(mocks.fetch).not.toHaveBeenCalled()
})
it("fetches a cold cache and refreshes expired data", async () => {
  expect(await (await request()).json()).toMatchObject({ status: "success", items })
  expect(mocks.set).toHaveBeenCalledTimes(1)
  mocks.get.mockResolvedValue({ updated: now - 864000000, items })
  expect(await (await request()).json()).toMatchObject({ status: "success", updatedTime: now })
  expect(mocks.fetch).toHaveBeenCalledTimes(2)
})
it("marks expired fallback and does not report an empty upstream response as success", async () => {
  mocks.get.mockResolvedValue({ updated: now - 864000000, items })
  mocks.fetch.mockResolvedValue([])
  expect(await (await request()).json()).toMatchObject({ status: "cache", stale: true, updatedTime: now - 864000000 })
  mocks.get.mockResolvedValue(undefined)
  expect((await request()).status).toBe(502)
})
it("rejects a retired ID even if an old getter remains", async () => {
  expect((await request("weibo")).status).toBe(404)
  expect(mocks.fetch).not.toHaveBeenCalled()
  expect(mocks.get).not.toHaveBeenCalled()
})
