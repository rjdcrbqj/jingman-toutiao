import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { createApp, defineEventHandler, toWebHandler } from "h3"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { getAccountConfig } from "../server/account/config"
import { createAccountSessionService } from "../server/account/session"
import { AccountStore } from "../server/account/store"
import { createPreferencesHandler } from "../server/api/account/preferences"
import type { PreferencesSnapshot } from "../shared/account"
import { mergePreferences } from "../shared/account"

const origin = "https://news.example"
const config = () => getAccountConfig({ ACCOUNT_ENABLED: "true", AUTH_BASE_URL: origin, AUTH_SECRET: "test-only-key-at-least-32-characters" })
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let sessions: ReturnType<typeof createAccountSessionService>
let cookies: Record<string, string>
let handler: ReturnType<typeof toWebHandler>

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
  await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
  store = new AccountStore(db)
  sessions = createAccountSessionService({ config, store: () => store })
  cookies = {}
  for (const id of ["account-a", "account-b"]) {
    await store.createAccount(id)
    const response = await toWebHandler(createApp().use(defineEventHandler(async (event) => {
      await sessions.createAccountSession(event, id)
      return { ok: true }
    })))(new Request(origin))
    cookies[id] = response.headers.get("set-cookie")!.split(";")[0]
  }
  handler = toWebHandler(createApp().use(createPreferencesHandler({ config, store: () => store, sessions })))
})
afterEach(async () => db.dispose())

function request(account = "account-a", method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return handler(new Request(`${origin}/api/account/preferences`, {
    method,
    headers: { "cookie": cookies[account] ?? "", "x-account-identity": account, origin, "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

describe("preferences HTTP boundary with real sessions and SQLite", () => {
  it("round-trips custom layout over authenticated HTTP and includes it in a CAS conflict snapshot", async () => {
    const layout = { version: 1, views: { hottest: ["chongbuluo-hot", "nowcoder"] }, modules: [{ id: "module-ai", name: "AIhot", sources: ["aihot"] }] }
    const saved = await request("account-a", "PATCH", { version: 0, patch: { layout } })
    expect(saved.status).toBe(200)
    expect((await saved.json() as PreferencesSnapshot).preferences.layout).toEqual(layout)
    expect((await (await request("account-a")).json() as PreferencesSnapshot).preferences.layout).toEqual(layout)
    expect((await (await request("account-b")).json() as PreferencesSnapshot).preferences.layout).toBeUndefined()
    const stale = await request("account-a", "PATCH", { version: 0, patch: { theme: "dark" } })
    expect(stale.status).toBe(409)
    expect((await stale.json() as { data: { snapshot: PreferencesSnapshot } }).data.snapshot.preferences.layout).toEqual(layout)
  })
  it("keeps A/B reads and writes independent and returns only their own snapshot", async () => {
    const a = await request("account-a", "PATCH", { version: 0, patch: { focus: ["nowcoder"], theme: "dark" } })
    expect(a.status).toBe(200)
    expect(await a.json()).toEqual({ preferences: { focus: ["nowcoder"], theme: "dark", column: "hottest" }, version: 1 })
    const b = await request("account-b")
    expect(await b.json()).toEqual({ preferences: { focus: [], theme: "auto", column: "hottest" }, version: 0 })
    expect((await request("account-b", "PATCH", { version: 0, patch: { theme: "light" } })).status).toBe(200)
    expect(await (await request()).json()).toEqual({ preferences: { focus: ["nowcoder"], theme: "dark", column: "hottest" }, version: 1 })
    expect(a.headers.get("cache-control")).toBe("no-store")
    expect(b.headers.get("cache-control")).toBe("no-store")
  })

  it.each(["GET", "PATCH"])("rejects client accountId query on %s instead of selecting another account", async (method) => {
    const response = await handler(new Request(`${origin}/api/account/preferences?accountId=account-b`, {
      method,
      headers: { "cookie": cookies["account-a"], "x-account-identity": "account-a", origin, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify({ version: 0, patch: { theme: "dark" } }),
    }))
    expect(response.status).toBe(400)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await store.getPreferences("account-a"))?.version).toBe(0)
    expect((await store.getPreferences("account-b"))?.version).toBe(0)
  })

  it("returns a fresh 409 snapshot and rebases only the explicit edit", async () => {
    await request("account-a", "PATCH", { version: 0, patch: { focus: ["nowcoder"], theme: "dark" } })
    const conflict = await request("account-a", "PATCH", { version: 0, patch: { theme: "light" } })
    expect(conflict.status).toBe(409)
    expect(conflict.headers.get("cache-control")).toBe("no-store")
    const { data: { snapshot } } = await conflict.json() as { data: { snapshot: PreferencesSnapshot } }
    expect(snapshot).toEqual({ preferences: { focus: ["nowcoder"], theme: "dark", column: "hottest" }, version: 1 })
    const rebased = mergePreferences(snapshot, { theme: "light" })
    expect(rebased).toEqual({ focus: ["nowcoder"], theme: "light", column: "hottest" })
    expect(snapshot.preferences.theme).toBe("dark")
    const saved = await request("account-a", "PATCH", { version: snapshot.version, patch: { theme: rebased.theme } })
    expect(await saved.json()).toEqual({ preferences: rebased, version: 2 })
    expect(mergePreferences(snapshot, { focus: [] }).focus).toEqual([])
  })

  it.each([
    { version: 0, patch: {}, accountId: "account-b" },
    { version: 0, patch: { accountId: "account-b" } },
    { version: -1, patch: {} },
    { version: 0.1, patch: {} },
    { version: "0", patch: {} },
    { version: 0 },
    { version: 0, patch: { theme: "bad" } },
    { version: 0, patch: { focus: ["missing-source"] } },
    [],
    null,
  ])("rejects invalid or client-selected account fields %# without mutation", async (body) => {
    const response = await request("account-a", "PATCH", body)
    expect(response.status).toBe(400)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await store.getPreferences("account-a"))?.version).toBe(0)
    expect((await store.getPreferences("account-b"))?.version).toBe(0)
  })

  it("requires a valid server cookie for reads and writes", async () => {
    for (const method of ["GET", "PATCH"]) {
      const response = await request("missing", method, method === "PATCH" ? { version: 0, patch: {} } : undefined, { authorization: "Bearer account-a" })
      expect(response.status).toBe(401)
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
  })

  it.each(["expired", "revoked"])("refuses the old %s session while B remains independent", async (state) => {
    if (state === "expired") await store.run("UPDATE account_sessions SET expires_at = 0 WHERE account_id = ?", ["account-a"])
    else await store.run("DELETE FROM account_sessions WHERE account_id = ?", ["account-a"])
    for (const method of ["GET", "PATCH"]) {
      const response = await request("account-a", method, method === "GET" ? undefined : { version: 0, patch: { theme: "dark" } })
      expect(response.status).toBe(401)
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
    expect((await request("account-b")).status).toBe(200)
    expect((await store.getPreferences("account-a"))?.version).toBe(0)
  })

  it.each<Record<string, string>>([{ origin: "https://evil.example" }, { origin: "null" }, { origin: "" }, { "sec-fetch-site": "cross-site" }])("rejects unsafe mutation origin %#", async (headers) => {
    const response = await request("account-a", "PATCH", { version: 0, patch: { theme: "dark" } }, headers)
    expect(response.status).toBe(403)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await store.getPreferences("account-a"))?.version).toBe(0)
  })

  it("rejects unsupported methods without writing", async () => {
    expect((await request("account-a", "POST", {})).status).toBe(405)
    expect((await store.getPreferences("account-a"))?.version).toBe(0)
  })
})
