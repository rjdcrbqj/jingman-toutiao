import { beforeEach, expect, it, vi } from "vitest"
import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { readNewsSnapshot, writeNewsSnapshot } from "../shared/browser-news-cache"

const response = { id: "amz123" as const, status: "success" as const, updatedTime: 1000, items: [{ id: "1", title: "已缓存资讯", url: "https://example.com/news" }] }
beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) })
})

it("restores news immediately in a new page while a background request is pending or fails", async () => {
  writeNewsSnapshot(response)
  const client = new QueryClient()
  let reject!: (reason: Error) => void
  const observer = new QueryObserver(client, {
    queryKey: ["source", "amz123"],
    initialData: () => readNewsSnapshot("amz123"),
    initialDataUpdatedAt: 1,
    queryFn: () => new Promise<typeof response>((_, fail) => {
      reject = fail
    }),
    retry: false,
  })
  const unsubscribe = observer.subscribe(() => {})
  expect(observer.getCurrentResult().isPending).toBe(false)
  expect(observer.getCurrentResult().isFetching).toBe(true)
  expect(observer.getCurrentResult().data?.items).toEqual(response.items)
  reject(new Error("offline"))
  await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true))
  expect(observer.getCurrentResult().data?.updatedTime).toBe(1000)
  unsubscribe()
  client.clear()
})

it("keeps platform snapshots separate and expires them after one day", () => {
  writeNewsSnapshot(response, 1000)
  expect(readNewsSnapshot("amz123", 2000)?.status).toBe("cache")
  expect(readNewsSnapshot("dny123", 2000)).toBeUndefined()
  expect(readNewsSnapshot("amz123", 1000 + 86400001)).toBeUndefined()
})

it("does not replace usable news with an empty response", () => {
  writeNewsSnapshot(response)
  writeNewsSnapshot({ ...response, items: [] })
  expect(readNewsSnapshot("amz123")?.items).toEqual(response.items)
})

it("ignores corrupt storage and works when browser storage is blocked or full", () => {
  vi.stubGlobal("localStorage", { getItem: () => "{broken", setItem: () => {
    throw new Error("full")
  } })
  expect(readNewsSnapshot("amz123")).toBeUndefined()
  expect(() => writeNewsSnapshot(response)).not.toThrow()
  vi.stubGlobal("localStorage", { getItem: () => {
    throw new Error("blocked")
  } })
  expect(readNewsSnapshot("amz123")).toBeUndefined()
})
