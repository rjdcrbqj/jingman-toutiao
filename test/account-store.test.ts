import { readFileSync } from "node:fs"
import type { Primitive } from "db0"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import cloudflareD1 from "db0/connectors/cloudflare-d1"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AccountStore } from "../server/account/store"

const migrationPath = "migrations/0001_accounts.sql"
let db: ReturnType<typeof createDatabase>
let store: AccountStore

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  store = new AccountStore(db)
})
afterEach(async () => {
  await db.dispose()
  vi.unstubAllGlobals()
})

async function migrate() {
  await db.exec(readFileSync(migrationPath, "utf8"))
  const fields = await db.prepare("PRAGMA table_info(account_preferences)").all() as { name: string }[]
  if (!fields.some(field => field.name === "layout")) await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
}

function reading(requestId: string, url = "https://news.example/article") {
  return {
    requestId,
    historyVersion: 0,
    sourceId: "nowcoder" as const,
    title: "新闻",
    url,
  }
}

describe("account persistence", () => {
  it("repeats migration without losing the existing news cache", async () => {
    await db.exec("CREATE TABLE cache (id TEXT PRIMARY KEY, data TEXT)")
    await db.prepare("INSERT INTO cache VALUES (?, ?)").run("nowcoder", "kept")
    await migrate()
    await store.createAccount("a", 100)
    await migrate()
    expect(await db.prepare("SELECT data FROM cache WHERE id = ?").get("nowcoder")).toEqual({ data: "kept" })
    expect(await store.getAccount("a")).toMatchObject({ id: "a", created_at: 100 })
    const tables = await store.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = ?", ["table"])
    expect(tables.map(row => row.name)).toEqual(expect.arrayContaining([
      "accounts",
      "account_identities",
      "account_sessions",
      "account_preferences",
      "reading_history",
      "login_challenges",
      "auth_rate_limits",
      "wechat_states",
      "account_history_requests",
    ]))
  })

  it("isolates account preferences and rejects stale competing updates", async () => {
    await migrate()
    await store.createAccount("a", 100)
    await store.createAccount("b", 100)
    expect(await store.updatePreferences("a", 0, { focus: ["nowcoder"], theme: "light" }, 110)).toEqual({
      preferences: { focus: ["nowcoder"], theme: "light", column: "hottest" },
      version: 1,
    })
    expect(await store.updatePreferences("a", 0, { theme: "dark" }, 120)).toBeNull()
    expect(await store.getPreferences("b")).toEqual({
      preferences: { focus: [], theme: "auto", column: "hottest" },
      version: 0,
    })
    expect(await store.getPreferences("missing")).toBeNull()
    expect(await store.updatePreferences("missing", 0, { theme: "dark" })).toBeNull()
  })

  it("enforces identity uniqueness and account foreign keys with bound values", async () => {
    await migrate()
    await store.createAccount("a", 1)
    await store.createAccount("b", 1)
    const sql = "INSERT INTO account_identities (id, account_id, provider, identifier, created_at) VALUES (?, ?, ?, ?, ?)"
    await store.run(sql, ["id-1", "a", "phone", "hash'); DROP TABLE accounts;--", 1])
    await expect(store.run(sql, ["id-2", "b", "phone", "hash'); DROP TABLE accounts;--", 1])).rejects.toThrow()
    await expect(store.run(sql, ["id-3", "missing", "phone", "different", 1])).rejects.toThrow()
    expect(await store.getAccount("b")).toMatchObject({ id: "b" })
  })

  it("executes quota and one-use SQL against the real database", async () => {
    await migrate()
    const reserve = `INSERT INTO auth_rate_limits (key, count, expires_at) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count`
    expect(await store.get(reserve, ["phone:hour", 1000, 2])).toEqual({ count: 1 })
    expect(await store.get(reserve, ["phone:hour", 1000, 2])).toEqual({ count: 2 })
    expect(await store.get(reserve, ["phone:hour", 1000, 2])).toBeNull()
    await store.run(`INSERT INTO login_challenges
      (id, phone_hash, code_hash, purpose, browser_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, ["challenge", "phone-hash", "code-hash", "login", "browser", 1000, 1])
    const consume = "UPDATE login_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ? AND attempts_left > 0 RETURNING id"
    expect(await store.get(consume, [10, "challenge", 10])).toEqual({ id: "challenge" })
    expect(await store.get(consume, [11, "challenge", 11])).toBeNull()
  })

  it("rolls back all batched changes when a later statement fails", async () => {
    await migrate()
    await store.createAccount("a", 1)
    await expect(store.batch([
      { sql: "UPDATE accounts SET history_version = 99 WHERE id = ?", params: ["a"] },
      { sql: "INSERT INTO accounts (id, created_at) VALUES (?, ?)", params: ["a", 2] },
    ])).rejects.toThrow()
    expect(await store.getAccount("a")).toMatchObject({ history_version: 0 })
  })

  it("keeps newer clicks when an older request retries and isolates histories", async () => {
    await migrate()
    await store.createAccount("a", 1)
    await store.createAccount("b", 1)
    expect(await store.addReading("a", reading("request-0001"), 10)).toBe("accepted")
    expect(await store.addReading("a", { ...reading("request-0002"), title: "更新" }, 20)).toBe("accepted")
    expect(await store.addReading("a", reading("request-0001"), 30)).toBe("duplicate")
    expect(await store.getHistory("a")).toEqual({ historyVersion: 0, entries: [{
      requestId: "request-0002",
      sourceId: "nowcoder",
      title: "更新",
      url: "https://news.example/article",
      viewedAt: 20,
    }] })
    expect(await store.getHistory("b")).toEqual({ historyVersion: 0, entries: [] })
    expect(await store.deleteReading("b", "https://news.example/article")).toBe(1)
    expect((await store.getHistory("a"))?.entries).toHaveLength(1)
  })

  it("caps retained history at 200 and does not revive a trimmed request within 24 hours", async () => {
    await migrate()
    await store.createAccount("a", 1)
    for (let i = 0; i <= 200; i++) {
      await store.addReading("a", reading(`request-${String(i).padStart(4, "0")}`, `https://news.example/${i}`), i + 10)
    }
    const history = await store.getHistory("a")
    expect(history?.entries).toHaveLength(200)
    expect(history?.entries[0].url).toBe("https://news.example/200")
    expect(await store.addReading("a", reading("request-0000", "https://news.example/0"), 300)).toBe("duplicate")
    expect((await store.getHistory("a"))?.entries.some(row => row.url.endsWith("/0"))).toBe(false)
  })

  it("rejects in-flight writes after delete and clear using history generation", async () => {
    await migrate()
    await store.createAccount("a", 1)
    await store.addReading("a", reading("request-0001"), 10)
    expect(await store.deleteReading("a", "https://news.example/article")).toBe(1)
    expect(await store.addReading("a", reading("request-0002"), 20)).toBe("stale")
    expect(await store.addReading("a", { ...reading("request-0003"), historyVersion: 1 }, 30)).toBe("accepted")
    expect(await store.clearHistory("a")).toBe(2)
    expect(await store.addReading("a", { ...reading("request-0004"), historyVersion: 1 }, 40)).toBe("stale")
    expect(await store.getHistory("a")).toEqual({ historyVersion: 2, entries: [] })
    expect(await store.addReading("missing", reading("request-0001"), 50)).toBe("missing")
  })
})

it("reports affected rows from RETURNING statements inside an atomic SQLite batch", async () => {
  await migrate()
  await store.createAccount("a", 1)
  const results = await store.batch([
    { sql: "UPDATE accounts SET history_version = history_version + 1 WHERE id = ? RETURNING history_version", params: ["a"] },
    { sql: "UPDATE accounts SET history_version = history_version + 1 WHERE id = ? RETURNING history_version", params: ["missing"] },
  ])
  expect(results).toEqual([
    { rows: [{ history_version: 1 }], changes: 1 },
    { rows: [], changes: 0 },
  ])
})

it("expires retry receipts after 24 hours and bounds unrelated cleanup", async () => {
  await migrate()
  await store.createAccount("a", 1)
  await store.addReading("a", reading("request-0001"), 10)
  await store.run(`WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 150)
    INSERT INTO account_history_requests (account_id, request_id, operation_id, accepted_at)
    SELECT ?, 'expired-' || n, 'unused', 1 FROM numbers`, ["a"])
  const now = 24 * 60 * 60 * 1000 + 10
  expect(await store.addReading("a", reading("request-0001"), now)).toBe("accepted")
  expect(await store.get("SELECT count(*) AS count FROM account_history_requests WHERE accepted_at = ?", [1])).toEqual({ count: 50 })
  expect((await store.getHistory("a"))?.entries[0].viewedAt).toBe(now)
})

it("treats zero affected SQLite writes as normal and fails closed without atomic adapter support", async () => {
  await migrate()
  expect(await store.run("DELETE FROM accounts WHERE id = ?", ["missing"])).toEqual({ changes: 0 })
  const unsupported = new AccountStore({ ...db, getInstance: async () => ({}) })
  await expect(unsupported.createAccount("a", 1)).rejects.toThrow("不支持原子批处理")
  expect(await store.getAccount("a")).toBeNull()
})

it("adapts actual SQLite execution through db0's D1 result and batch boundary", async () => {
  await migrate()
  interface Native {
    prepare: (sql: string) => {
      reader: boolean
      readonly: boolean
      all: (...params: Primitive[]) => Record<string, unknown>[]
      get: (...params: Primitive[]) => unknown
      run: (...params: Primitive[]) => { changes: number }
    }
    transaction: <T>(callback: () => T) => () => T
  }
  interface Shape {
    success: boolean
    results: Record<string, unknown>[]
    meta: { changes: number }
  }
  interface Statement {
    sql: string
    params: Primitive[]
    bind: (...params: Primitive[]) => Statement
    all: () => Promise<Shape>
    run: () => Promise<Shape>
    first: () => Promise<unknown>
  }
  const native = await db.getInstance() as Native
  function execute(sql: string, params: Primitive[]): Shape {
    const prepared = native.prepare(sql)
    if (prepared.reader) {
      const results = prepared.all(...params)
      const changes = prepared.readonly ? 0 : (native.prepare("SELECT changes() AS count").get() as { count: number }).count
      return { success: true, results, meta: { changes } }
    }
    return { success: true, results: [], meta: { changes: prepared.run(...params).changes } }
  }
  function statement(sql: string, params: Primitive[] = []): Statement {
    return {
      sql,
      params,
      bind: (...values) => statement(sql, values),
      all: async () => execute(sql, params),
      run: async () => execute(sql, params),
      first: async () => native.prepare(sql).get(...params) ?? null,
    }
  }
  vi.stubGlobal("__env__", { ACCOUNT_TEST_DB: {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Statement[]) => native.transaction(() => statements.map(item => execute(item.sql, item.params)))(),
  } })
  const d1Store = new AccountStore(createDatabase(cloudflareD1({ bindingName: "ACCOUNT_TEST_DB" })))
  await d1Store.createAccount("d1-a", 1)
  expect(await d1Store.run("UPDATE accounts SET history_version = ? WHERE id = ?", [2, "d1-a"])).toEqual({ changes: 1 })
  expect(await d1Store.run("DELETE FROM accounts WHERE id = ?", ["missing"])).toEqual({ changes: 0 })
  expect(await d1Store.getAccount("missing")).toBeNull()
  expect(await d1Store.updatePreferences("d1-a", 0, { theme: "light" })).toMatchObject({ version: 1 })
  expect(await d1Store.addReading("d1-a", { ...reading("request-d100"), historyVersion: 2 }, 100)).toBe("accepted")
  expect((await d1Store.getHistory("d1-a"))?.entries).toHaveLength(1)
  expect(await d1Store.clearHistory("d1-a")).toBe(3)
  const results = await d1Store.batch([{ sql: "UPDATE accounts SET history_version = 4 WHERE id = ? RETURNING history_version", params: ["d1-a"] }])
  expect(results).toEqual([{ rows: [{ history_version: 4 }], changes: 1 }])
  await expect(d1Store.batch([
    { sql: "DELETE FROM account_preferences WHERE account_id = ?", params: ["d1-a"] },
    { sql: "INSERT INTO accounts (id, created_at) VALUES (?, ?)", params: ["d1-a", 1] },
  ])).rejects.toThrow()
  expect(await d1Store.getPreferences("d1-a")).toMatchObject({ version: 1 })
})

it("rejects a D1 failure envelope even when it contains zero affected rows", async () => {
  // 仅表征外部 D1 返回边界；所有数据库行为测试均使用上面的真实 SQLite。
  vi.stubGlobal("__env__", { ACCOUNT_TEST_DB: {
    prepare: () => ({ bind: () => ({ run: async () => ({ success: false, meta: { changes: 0 } }) }) }),
  } })
  const d1Store = new AccountStore(createDatabase(cloudflareD1({ bindingName: "ACCOUNT_TEST_DB" })))
  await expect(d1Store.run("DELETE FROM accounts WHERE id = ?", ["a"])).rejects.toThrow("数据库写入失败")
})
