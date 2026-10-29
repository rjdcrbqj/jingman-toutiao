import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { createApp, createError, defineEventHandler, getQuery, toWebHandler } from "h3"
import type { EventHandler } from "h3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getAccountConfig, publicAccountConfig } from "../server/account/config"
import { assertSameOrigin, hmacDigest, sha256 } from "../server/account/security"
import { createAccountSessionService } from "../server/account/session"
import { AccountStore } from "../server/account/store"
import { createAccountConfigHandler } from "../server/api/account/config.get"
import { createAccountSessionHandler } from "../server/api/account/session.get"
import { createAccountLogoutHandler } from "../server/api/account/logout.post"
import auth from "../server/middleware/auth"
import oldLogin from "../server/api/login"
import oldEnableLogin from "../server/api/enable-login"
import oldGithub from "../server/api/oauth/github"
import oldSync from "../server/api/me/sync"
import { sources } from "../shared/sources"
import { TTL } from "../shared/consts"
import { logger } from "../server/utils/logger"

// Only the external news provider is replaced; cache and account SQL remain real.
vi.mock("../server/getters", () => ({ getters: { nowcoder: async () => [{ id: "fresh", title: "新资讯", url: "https://news.example/fresh" }] } }))

const origin = "https://news.example"
const env = {
  ACCOUNT_ENABLED: "true",
  AUTH_BASE_URL: origin,
  AUTH_SECRET: "test-only-private-key-at-least-32-characters",
}
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let now: number
let service: ReturnType<typeof createAccountSessionService>

function request(handler: EventHandler, path = "/api/account/session", options: RequestInit = {}) {
  return toWebHandler(createApp().use(handler))(new Request(`${origin}${path}`, options))
}

async function login(cookie?: string) {
  return request(defineEventHandler(async (event) => {
    await service.createAccountSession(event, "account-a")
    return { ok: true }
  }), "/test-login", { headers: cookie ? { cookie } : {} })
}

function cookieOf(response: Response) {
  return response.headers.get("set-cookie")!.split(";")[0]
}

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
  await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
  store = new AccountStore(db)
  await store.createAccount("account-a", 100)
  now = 1_800_000_000_000
  service = createAccountSessionService({ config: () => getAccountConfig(env), store: () => store, now: () => now })
})

afterEach(async () => {
  await db.dispose()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("account configuration", () => {
  it.each([
    {},
    { ...env, ACCOUNT_ENABLED: "false" },
    { ...env, AUTH_SECRET: "short" },
    { ...env, AUTH_BASE_URL: "https://news.example/path" },
    { ...env, AUTH_BASE_URL: "https://news.example?redirect=x" },
    { ...env, AUTH_BASE_URL: "https://user:pass@news.example" },
    { ...env, AUTH_BASE_URL: "http://public.example" },
  ])("fails closed for absent or unsafe core config %#", (input) => {
    expect(publicAccountConfig(getAccountConfig(input))).toEqual({ enabled: false, methods: { phone: false, wechat: false } })
  })

  it("keeps existing account access enabled with no login providers", async () => {
    const response = await request(createAccountConfigHandler(() => getAccountConfig(env)), "/api/account/config")
    expect(await response.json()).toEqual({ enabled: true, methods: { phone: false, wechat: false } })
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("advertises only complete providers and never exposes secret keys", () => {
    const complete = {
      ...env,
      SMS_SECRET_ID: "sms-id",
      SMS_SECRET_KEY: "sms-secret",
      SMS_SDK_APP_ID: "sms-app",
      SMS_SIGN_NAME: "sign",
      SMS_TEMPLATE_ID: "template",
      TURNSTILE_SITE_KEY: "public-site-key",
      TURNSTILE_SECRET_KEY: "turnstile-secret",
      WECHAT_APP_ID: "wechat-app",
      WECHAT_APP_SECRET: "wechat-secret",
    }
    expect(publicAccountConfig(getAccountConfig(complete))).toEqual({ enabled: true, methods: { phone: true, wechat: true }, turnstileSiteKey: "public-site-key" })
    expect(publicAccountConfig(getAccountConfig({ ...complete, TURNSTILE_SECRET_KEY: "" }))).toEqual({ enabled: true, methods: { phone: false, wechat: true } })
    expect(JSON.stringify(publicAccountConfig(getAccountConfig(complete)))).not.toMatch(/sms-secret|wechat-secret|turnstile-secret|test-only/)
  })
})

describe("cookie sessions through real H3 and SQLite", () => {
  it("sets a host-only secure cookie, stores only its digest and expires in 30 days", async () => {
    const response = await login()
    const cookie = response.headers.get("set-cookie")!
    expect(cookie).toMatch(/^__Host-jingman_session=[a-f0-9]{64};/)
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Secure")
    expect(cookie).toContain("SameSite=Lax")
    expect(cookie).toContain("Path=/")
    expect(cookie).toContain("Max-Age=2592000")
    expect(cookie).not.toContain("Domain=")
    const raw = cookieOf(response).split("=")[1]
    const rows = await store.all("SELECT * FROM account_sessions")
    expect(rows).toEqual([{ token_hash: await sha256(raw), account_id: "account-a", created_at: now, expires_at: now + 2_592_000_000 }])
    expect(JSON.stringify(rows)).not.toContain(raw)
    expect(await response.json()).toEqual({ ok: true })
  })

  it("returns only account identity labels and authenticates without provider config", async () => {
    await store.run("INSERT INTO account_identities (id,account_id,provider,identifier,masked_phone,created_at) VALUES (?,?,?,?,?,?)", ["phone", "account-a", "phone", "sensitive-phone-hmac", "138****1234", 1])
    await store.run("INSERT INTO account_identities (id,account_id,provider,identifier,union_id,created_at) VALUES (?,?,?,?,?,?)", ["wechat", "account-a", "wechat", "app:private-openid", "private-unionid", 2])
    const response = await request(createAccountSessionHandler(service), undefined, { headers: { cookie: cookieOf(await login()) } })
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ account: { id: "account-a", createdAt: 100 }, identities: [{ provider: "phone", label: "138****1234" }, { provider: "wechat", label: "微信" }] })
  })

  it("rejects missing, tampered, legacy bearer and expired sessions", async () => {
    const cookie = cookieOf(await login())
    for (const headers of [{}, { cookie: `${cookie}x` }, { cookie: `__Host-jingman_session=${"0".repeat(64)}` }, { authorization: "Bearer old-jwt" }] as NonNullable<RequestInit["headers"]>[]) {
      const response = await request(createAccountSessionHandler(service), undefined, { headers })
      expect(response.status).toBe(401)
      expect(response.headers.get("cache-control")).toBe("no-store")
    }
    now += 2_592_000_000
    expect((await request(createAccountSessionHandler(service), undefined, { headers: { cookie } })).status).toBe(401)
  })

  it("revokes only the current session on logout and clears its cookie", async () => {
    const first = cookieOf(await login())
    const second = cookieOf(await login())
    const response = await request(createAccountLogoutHandler(service), "/api/account/logout", { method: "POST", headers: { origin, "cookie": first, "x-account-identity": "account-a" } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(response.headers.get("set-cookie")).toMatch(/__Host-jingman_session=;/)
    expect((await request(createAccountSessionHandler(service), undefined, { headers: { cookie: first } })).status).toBe(401)
    expect((await request(createAccountSessionHandler(service), undefined, { headers: { cookie: second } })).status).toBe(200)
    expect((await store.all("SELECT * FROM account_sessions"))).toHaveLength(1)
  })

  it("rotates a previous browser session and performs bounded expiry cleanup", async () => {
    const first = cookieOf(await login())
    for (let i = 0; i < 105; i++) await store.run("INSERT INTO account_sessions VALUES (?,?,?,?)", [`expired-${i}`, "account-a", 1, now - 1])
    const second = cookieOf(await login(first))
    expect(second).not.toBe(first)
    expect((await request(createAccountSessionHandler(service), undefined, { headers: { cookie: first } })).status).toBe(401)
    expect((await store.all("SELECT * FROM account_sessions WHERE expires_at <= ?", [now]))).toHaveLength(5)
  })

  it.each([undefined, "null", "https://evil.example", "https://news.example.evil", "http://news.example"])("rejects logout origin %s without revoking the cookie", async (badOrigin) => {
    const cookie = cookieOf(await login())
    const response = await request(createAccountLogoutHandler(service), "/api/account/logout", { method: "POST", headers: { cookie, ...(badOrigin ? { origin: badOrigin } : {}) } })
    expect(response.status).toBe(403)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect((await request(createAccountSessionHandler(service), undefined, { headers: { cookie } })).status).toBe(200)
  })

  it("fails closed if account core is disabled", async () => {
    const disabled = createAccountSessionService({ config: () => getAccountConfig({}), store: () => store })
    const response = await request(createAccountSessionHandler(disabled))
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })
})

describe("same-origin and old auth boundaries", () => {
  it("rejects conflicting fetch metadata and untrusted forwarded host", async () => {
    const handler = defineEventHandler((event) => {
      assertSameOrigin(event, getAccountConfig(env))
      return { ok: true }
    })
    expect((await request(handler, undefined, { method: "POST", headers: { origin, "sec-fetch-site": "cross-site" } })).status).toBe(403)
    expect((await request(handler, undefined, { method: "POST", headers: { "origin": "https://evil.example", "x-forwarded-host": "evil.example" } })).status).toBe(403)
    expect((await request(handler, undefined, { method: "POST", headers: { origin } })).status).toBe(200)
  })

  it("removes GitHub auth and bearer sync bypasses", async () => {
    for (const [path, handler] of [["/api/login", oldLogin], ["/api/oauth/github", oldGithub], ["/api/me/sync", oldSync]] as const) {
      for (const method of ["GET", "POST"]) {
        const response = await request(handler, path, { method, headers: { authorization: "Bearer legacy", cookie: "user_jwt=legacy" } })
        expect(response.status).toBe(410)
        expect(response.headers.get("cache-control")).toBe("no-store")
        expect(response.headers.get("location")).toBeNull()
      }
    }
    expect(await (await request(oldEnableLogin, "/api/enable-login")).json()).toEqual({ enable: false })
  })

  it("leaves guest manual news refresh available regardless of account or GitHub configuration", async () => {
    for (const enabled of ["true", "false"]) {
      vi.stubEnv("ACCOUNT_ENABLED", enabled)
      vi.stubEnv("G_CLIENT_ID", "")
      vi.stubEnv("G_CLIENT_SECRET", "")
      const app = createApp().use(auth).use(defineEventHandler(event => ({ guestRefreshAllowed: event.context.disabledLogin || !!event.context.user })))
      const response = await toWebHandler(app)(new Request(`${origin}/api/s?id=nowcoder&latest=true`))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ guestRefreshAllowed: true })
    }
  })

  it("serves cached public news and refreshes it for a guest through the real news endpoint", async () => {
    // This legacy handler expects Nitro runtime globals, outside its unit-test preset.
    for (const [name, value] of Object.entries({ defineEventHandler, createError, getQuery, sources, TTL, logger })) vi.stubGlobal(name, value)
    vi.stubGlobal("useDatabase", () => db)
    const { default: news } = await import("../server/api/s/index")
    await db.exec("CREATE TABLE cache (id TEXT PRIMARY KEY, updated INTEGER, data TEXT)")
    const stale = [{ id: "cached", title: "缓存资讯", url: "https://news.example/cached" }]
    for (const enabled of ["true", "false"]) {
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
      vi.stubEnv("ACCOUNT_ENABLED", enabled)
      vi.stubEnv("G_CLIENT_ID", "")
      vi.stubEnv("G_CLIENT_SECRET", "")
      const updated = Date.now() - sources.nowcoder.interval - 1000
      await db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run("nowcoder", updated, JSON.stringify(stale))
      const handler = toWebHandler(createApp().use(auth).use(news))
      const cached = await handler(new Request(`${origin}/api/s?id=nowcoder`))
      expect(cached.status).toBe(200)
      expect(await cached.json()).toMatchObject({ status: "cache", items: stale })
      const fresh = await handler(new Request(`${origin}/api/s?id=nowcoder&latest=true`))
      expect(fresh.status).toBe(200)
      expect(await fresh.json()).toMatchObject({ status: "success", items: [{ id: "fresh", title: "新资讯" }] })
      expect(await db.prepare("SELECT data FROM cache WHERE id = ?").get("nowcoder")).toEqual({ data: JSON.stringify([{ id: "fresh", title: "新资讯", url: "https://news.example/fresh" }]) })
    }
  })

  it("guards new personal writes in middleware before reaching their handler", async () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
    const app = createApp().use(auth).use(defineEventHandler(() => ({ reached: true })))
    expect((await toWebHandler(app)(new Request(`${origin}/api/account/preferences`, { method: "PATCH", headers: { origin: "https://evil.example" } }))).status).toBe(403)
  })

  it("uses standard SHA256 and keyed digests", async () => {
    expect(await sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    expect(await hmacDigest("key", "The quick brown fox jumps over the lazy dog")).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8")
  })
})
