import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { createApp, defineEventHandler, toWebHandler } from "h3"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { getAccountConfig } from "../server/account/config"
import { createAccountSessionService } from "../server/account/session"
import { AccountStore } from "../server/account/store"
import { createHistoryHandler } from "../server/api/account/history"
import type { HistorySnapshot } from "../shared/account"

const origin = "https://news.example"
const config = () => getAccountConfig({ ACCOUNT_ENABLED: "true", AUTH_BASE_URL: origin, AUTH_SECRET: "test-only-key-at-least-32-characters" })
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let cookies: Record<string, string>
let handler: ReturnType<typeof toWebHandler>
let now: number

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
  store = new AccountStore(db)
  const sessions = createAccountSessionService({ config, store: () => store })
  cookies = {}
  for (const id of ["a", "b"]) {
    await store.createAccount(id)
    const response = await toWebHandler(createApp().use(defineEventHandler(async (event) => {
      await sessions.createAccountSession(event, id)
      return { ok: true }
    })))(new Request(origin))
    cookies[id] = response.headers.get("set-cookie")!.split(";")[0]
  }
  now = 1_800_000_000_000
  handler = toWebHandler(createApp().use(createHistoryHandler({ config, store: () => store, sessions, now: () => now })))
})
afterEach(async () => db.dispose())

function reading(index = 0, historyVersion = 0, url = `https://article.example/${index}`) {
  return { requestId: `request-${String(index).padStart(4, "0")}`, historyVersion, url, title: `新闻${index}`, sourceId: "baidu" }
}
function request(account = "a", method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return handler(new Request(`${origin}/api/account/history`, {
    method,
    headers: { "cookie": cookies[account] ?? "", origin, "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

describe("history HTTP boundary with real sessions and SQLite", () => {
  it("isolates A/B reads, writes, and deletes even with equal request IDs and URLs", async () => {
    const a = await request("a", "POST", reading())
    expect(a.status).toBe(200)
    expect(await a.json()).toEqual({ historyVersion: 0, entries: [{ requestId: "request-0000", url: "https://article.example/0", title: "新闻0", sourceId: "baidu", viewedAt: now }] })
    expect(await (await request("b")).json()).toEqual({ historyVersion: 0, entries: [] })
    expect((await request("b", "POST", { ...reading(), title: "B的新闻" })).status).toBe(200)
    expect(await (await request("a", "DELETE", {})).json()).toEqual({ historyVersion: 1 })
    expect(await (await request("a")).json()).toEqual({ historyVersion: 1, entries: [] })
    expect((await (await request("b")).json() as HistorySnapshot).entries[0].title).toBe("B的新闻")
    expect(a.headers.get("cache-control")).toBe("no-store")
  })

  it.each(["GET", "POST", "DELETE"])("rejects accountId query on %s and changes neither account", async (method) => {
    const response = await handler(new Request(`${origin}/api/account/history?accountId=b`, {
      method,
      headers: { "cookie": cookies.a, origin, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(method === "POST" ? reading() : {}),
    }))
    expect(response.status).toBe(400)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await store.getHistory("a")).toEqual({ historyVersion: 0, entries: [] })
    expect(await store.getHistory("b")).toEqual({ historyVersion: 0, entries: [] })
  })

  it("uses server time, deduplicates URLs, and does not replay a prior request within 24h", async () => {
    await request("a", "POST", reading())
    now += 100
    await request("a", "POST", reading(1, 0, "https://article.example/0"))
    now += 100
    const retry = await request("a", "POST", reading())
    expect(retry.status).toBe(200)
    expect(await retry.json()).toEqual({ historyVersion: 0, entries: [{ requestId: "request-0001", url: "https://article.example/0", title: "新闻1", sourceId: "baidu", viewedAt: now - 100 }] })
  })

  it("caps HTTP-created history at 200 and retains retry protection after trimming", async () => {
    for (let index = 0; index <= 200; index++) {
      now++
      expect((await request("a", "POST", reading(index))).status).toBe(200)
    }
    const retry = await request("a", "POST", reading())
    const snapshot = await retry.json() as HistorySnapshot
    expect(snapshot.entries).toHaveLength(200)
    expect(snapshot.entries[0].url).toBe("https://article.example/200")
    expect(snapshot.entries.some((entry: { url: string }) => entry.url === "https://article.example/0")).toBe(false)
  })

  it.each([{}, { url: "https://article.example/0" }])("rejects delayed writes after deletion %# and allows new clicks at the fresh generation", async (deletion) => {
    await request("a", "POST", reading())
    const deleted = await request("a", "DELETE", deletion)
    expect(deleted.status).toBe(200)
    expect(deleted.headers.get("cache-control")).toBe("no-store")
    expect(await deleted.json()).toEqual({ historyVersion: 1 })
    for (const input of [reading(), reading(1)]) {
      const stale = await request("a", "POST", input)
      expect(stale.status).toBe(409)
      expect(stale.headers.get("cache-control")).toBe("no-store")
      expect((await stale.json() as { data: { snapshot: HistorySnapshot } }).data.snapshot).toEqual({ historyVersion: 1, entries: [] })
    }
    expect((await request("a", "POST", reading(2, 1))).status).toBe(200)
    expect((await (await request()).json() as HistorySnapshot).entries).toHaveLength(1)
  })

  it.each([
    ["POST", { ...reading(), accountId: "b" }],
    ["POST", { ...reading(), viewedAt: 1 }],
    ["POST", { ...reading(), historyVersion: -1 }],
    ["POST", { ...reading(), url: "javascript:alert(1)" }],
    ["POST", { ...reading(), sourceId: "unknown" }],
    ["DELETE", { accountId: "b" }],
    ["DELETE", { url: "" }],
    ["DELETE", { url: "file:///secret" }],
    ["DELETE", null],
  ])("rejects invalid personal-data input %#", async (method, body) => {
    const response = await request("a", method as string, body)
    expect(response.status).toBe(400)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await store.getHistory("a")).toEqual({ historyVersion: 0, entries: [] })
    expect(await store.getHistory("b")).toEqual({ historyVersion: 0, entries: [] })
  })

  it("requires authentication on every supported method", async () => {
    for (const method of ["GET", "POST", "DELETE"]) {
      const response = await request("missing", method, method === "GET" ? undefined : reading())
      expect(response.status).toBe(401)
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
  })

  it.each(["expired", "revoked"])("rejects old %s cookies on GET/POST/DELETE while B stays readable", async (state) => {
    await request("a", "POST", reading())
    if (state === "expired") await store.run("UPDATE account_sessions SET expires_at = 0 WHERE account_id = ?", ["a"])
    else await store.run("DELETE FROM account_sessions WHERE account_id = ?", ["a"])
    for (const method of ["GET", "POST", "DELETE"]) {
      const response = await request("a", method, method === "GET" ? undefined : method === "POST" ? reading(1) : {})
      expect(response.status).toBe(401)
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
    expect((await request("b")).status).toBe(200)
    expect((await store.getHistory("a"))?.entries).toHaveLength(1)
  })

  it.each(["POST", "DELETE"])("requires same-origin %s and refuses unsupported verbs", async (method) => {
    const response = await request("a", method, method === "POST" ? reading() : {}, { origin: "https://evil.example" })
    expect(response.status).toBe(403)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await request("a", "PATCH", {})).status).toBe(405)
    expect(await store.getHistory("a")).toEqual({ historyVersion: 0, entries: [] })
  })
})
