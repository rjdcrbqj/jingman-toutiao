import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { createApp, defineEventHandler, toWebHandler } from "h3"
import type { EventHandler } from "h3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getAccountConfig, publicAccountConfig } from "../server/account/config"
import { AccountStore } from "../server/account/store"
import { sha256 } from "../server/account/security"
import { ACCOUNT_SESSION_COOKIE, createAccountSessionService } from "../server/account/session"
import { WECHAT_BROWSER_COOKIE, createWechatFlow } from "../server/account/wechat-flow"
import { createWechatCodeExchange } from "../server/account/providers/wechat"
import { createWechatStartHandler } from "../server/api/account/wechat/start.post"
import { createWechatCallbackHandler } from "../server/api/account/wechat/callback.get"

const origin = "https://news.example"
let config = getAccountConfig({ ACCOUNT_ENABLED: "true", AUTH_BASE_URL: origin, AUTH_SECRET: "test-secret-with-more-than-thirty-two-bytes", WECHAT_APP_ID: "website-app", WECHAT_APP_SECRET: "private-app-secret" })
const initialConfig = config
let now: number
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let exchange: ReturnType<typeof vi.fn<(code: string) => Promise<{ openId: string, unionId?: string }>>>
let flow: ReturnType<typeof createWechatFlow>
let sessions: ReturnType<typeof createAccountSessionService>
let cookieIdentities: Map<string, string>

function request(handler: EventHandler, path: string, cookie = "", body?: unknown, headers: Record<string, string> = {}) {
  return toWebHandler(createApp().use(handler))(new Request(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie, ...(cookieIdentities.has(cookie) ? { "x-account-identity": cookieIdentities.get(cookie)! } : {}), ...(body === undefined ? {} : { "content-type": "application/json", origin }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }))
}
async function start(purpose: "login" | "bind" = "login", cookie = "") {
  const response = await request(createWechatStartHandler(flow, () => config), "/api/account/wechat/start", cookie, { purpose })
  expect(response.status).toBe(200)
  const { url } = await response.json() as { url: string }
  return { response, url: new URL(url), state: new URL(url).searchParams.get("state")!, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? cookie }
}
function finish(state: string, cookie: string, extra = "", code = "valid-code") {
  return request(createWechatCallbackHandler(flow), `/api/account/wechat/callback?state=${state}&code=${code}${extra}`, cookie, undefined, { "sec-fetch-site": "cross-site" })
}
async function accountCookie(id: string) {
  if (!await store.getAccount(id)) await store.createAccount(id, now)
  const token = crypto.randomUUID().replaceAll("-", "").repeat(2)
  await store.run("INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [await sha256(token), id, now, now + 60_000])
  const cookie = `${ACCOUNT_SESSION_COOKIE}=${token}`
  cookieIdentities.set(cookie, id)
  return cookie
}
const location = (response: Response) => response.headers.get("location")

beforeEach(async () => {
  config = { ...initialConfig, wechat: { ...initialConfig.wechat! } }
  cookieIdentities = new Map()
  now = Date.UTC(2026, 9, 20, 5)
  db = createDatabase(sqlite({ name: ":memory:" }))
  await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
  await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
  store = new AccountStore(db)
  exchange = vi.fn(async () => ({ openId: "open-id" }))
  sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
  flow = createWechatFlow({ config: () => config, store: () => store, sessions, exchange, now: () => now })
})
afterEach(async () => {
  await db.dispose()
})

describe("weChat state and real H3/SQLite boundaries", () => {
  it("uses official qrconnect, fixed callback and hashed ten-minute state/browser credentials", async () => {
    const result = await start()
    expect(result.url.origin + result.url.pathname).toBe("https://open.weixin.qq.com/connect/qrconnect")
    expect(result.url.searchParams.get("appid")).toBe("website-app")
    expect(result.url.searchParams.get("scope")).toBe("snsapi_login")
    expect(result.url.searchParams.get("response_type")).toBe("code")
    expect(result.url.searchParams.get("redirect_uri")).toBe(`${origin}/api/account/wechat/callback`)
    expect(result.url.hash).toBe("#wechat_redirect")
    expect(result.state).toMatch(/^[a-f0-9]{64}$/)
    const cookies = result.response.headers.get("set-cookie")!
    for (const flag of [WECHAT_BROWSER_COOKIE, "Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(cookies).toContain(flag)
    expect(result.response.headers.get("cache-control")).toBe("no-store")
    const rows = await store.all("SELECT * FROM wechat_states")
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ purpose: "login", account_id: null, created_at: now, expires_at: now + 600_000, consumed_at: null })
    expect(JSON.stringify(rows)).not.toContain(result.state)
    expect(JSON.stringify(rows)).not.toContain(result.cookie.split("=")[1])
    expect(result.url.toString()).not.toContain("private-app-secret")
  })
  it("requires exact origin and rejects forged identifiers, redirects and unknown purposes", async () => {
    const handler = createWechatStartHandler(flow, () => config)
    const origins: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "" }, { origin, "sec-fetch-site": "cross-site" }]
    for (const headers of origins) {
      expect((await request(handler, "/api/account/wechat/start", "", { purpose: "login" }, headers)).status).toBe(403)
    }
    for (const input of [{ purpose: "merge" }, { purpose: "bind", accountId: "forged" }, { purpose: "login", returnTo: "https://evil.example" }, null, []]) {
      expect((await request(handler, "/api/account/wechat/start", "", input)).status).toBe(400)
    }
    expect(await store.all("SELECT * FROM wechat_states")).toHaveLength(0)
  })
  it("disables the method without full config and never creates state", async () => {
    config = { ...config, wechat: undefined }
    expect(publicAccountConfig(config).methods.wechat).toBe(false)
    expect((await request(createWechatStartHandler(flow, () => config), "/api/account/wechat/start", "", { purpose: "login" })).status).toBe(503)
    expect(await store.all("SELECT * FROM wechat_states")).toHaveLength(0)
  })
  it("creates an account and a cookie session only after the verified callback, and reuses the identity", async () => {
    const first = await start()
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(0)
    const response = await finish(first.state, first.cookie)
    expect(response.status).toBe(302)
    expect(location(response)).toBe(`${origin}/?account=wechat-success`)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(response.headers.get("set-cookie")).toContain(`${ACCOUNT_SESSION_COOKIE}=`)
    const sessionCookie = response.headers.get("set-cookie")!.split(";")[0]
    const session = await request(defineEventHandler(event => sessions.getSession(event)), "/api/account/session", sessionCookie)
    expect((await session.json() as { identities: unknown[] }).identities).toEqual([{ provider: "wechat", label: "微信" }])
    const second = await start("login", first.cookie)
    expect(location(await finish(second.state, second.cookie))).toBe(`${origin}/?account=wechat-success`)
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(1)
    expect(await store.all("SELECT union_id FROM account_identities")).toEqual([{ union_id: null }])
    expect(await store.all("SELECT * FROM account_preferences")).toHaveLength(1)
  })
  it.each(["wrong-state", "expired", "other-browser", "missing-browser", "changed-app"])("rejects %s before creating identity or exchanging code", async (failure) => {
    const attempt = await start()
    if (failure === "expired") now += 600_000
    if (failure === "changed-app") config.wechat = { ...config.wechat!, appId: "another-app" }
    const cookie = failure === "other-browser" ? `${WECHAT_BROWSER_COOKIE}=${"b".repeat(64)}` : failure === "missing-browser" ? "" : attempt.cookie
    const response = await finish(failure === "wrong-state" ? "a".repeat(64) : attempt.state, cookie)
    expect(location(response)).toBe(`${origin}/?account=wechat-error`)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(0)
    expect(exchange).not.toHaveBeenCalled()
  })
  it("atomically consumes state once under concurrent callbacks and blocks replay", async () => {
    const attempt = await start()
    const responses = await Promise.all([finish(attempt.state, attempt.cookie), finish(attempt.state, attempt.cookie)])
    expect(responses.map(location).sort()).toEqual([`${origin}/?account=wechat-error`, `${origin}/?account=wechat-success`])
    expect(exchange).toHaveBeenCalledTimes(1)
    expect(await store.all("SELECT * FROM account_sessions")).toHaveLength(1)
    expect(location(await finish(attempt.state, attempt.cookie))).toBe(`${origin}/?account=wechat-error`)
    expect(exchange).toHaveBeenCalledTimes(1)
  })
  it("reuses one account when independent authorizations log into the same identity concurrently", async () => {
    const first = await start()
    const second = await start()
    const responses = await Promise.all([finish(first.state, first.cookie), finish(second.state, second.cookie)])
    expect(responses.map(location)).toEqual([`${origin}/?account=wechat-success`, `${origin}/?account=wechat-success`])
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(1)
    expect(await store.all("SELECT * FROM account_preferences")).toHaveLength(1)
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(1)
    expect(await store.all("SELECT * FROM account_sessions")).toHaveLength(2)
  })
  it("keeps login purpose separate from binding even if a current account cookie is present", async () => {
    const previous = await accountCookie("previous-account")
    const attempt = await start("login", previous)
    const response = await finish(attempt.state, `${previous}; ${attempt.cookie}`)
    expect(location(response)).toBe(`${origin}/?account=wechat-success`)
    const identity = await store.get<{ account_id: string }>("SELECT account_id FROM account_identities")
    expect(identity?.account_id).not.toBe("previous-account")
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(2)
    expect(await store.all("SELECT account_id FROM account_sessions")).toEqual([{ account_id: identity!.account_id }])
  })
  it("consumes a cancelled authorization and returns safely without tokens in the URL", async () => {
    const attempt = await start()
    expect(location(await finish(attempt.state, attempt.cookie, "", ""))).toBe(`${origin}/?account=wechat-error`)
    expect(location(await finish(attempt.state, attempt.cookie))).toBe(`${origin}/?account=wechat-error`)
    expect(exchange).not.toHaveBeenCalled()
    expect((await store.all("SELECT consumed_at FROM wechat_states"))[0].consumed_at).toBe(now)
  })
  it("rejects caller-selected purpose/account/return path and duplicate callback fields", async () => {
    for (const extra of ["&purpose=bind", "&accountId=forged", "&returnTo=https://evil.example", "&state=forged", "&code=forged"]) {
      const attempt = await start()
      expect(location(await finish(attempt.state, attempt.cookie, extra))).toBe(`${origin}/?account=wechat-error`)
    }
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(0)
  })
  it("does not trust request host or forwarded host for the authorization callback", async () => {
    const response = await request(createWechatStartHandler(flow, () => config), "/api/account/wechat/start", "", { purpose: "login" }, { "host": "evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" })
    expect(new URL((await response.json() as { url: string }).url).searchParams.get("redirect_uri")).toBe(`${origin}/api/account/wechat/callback`)
  })
  it("does not establish a session when the session database fails after external verification", async () => {
    const attempt = await start()
    exchange.mockImplementationOnce(async () => {
      await db.exec("DROP TABLE account_sessions")
      return { openId: "open-id" }
    })
    const response = await finish(attempt.state, attempt.cookie)
    expect(location(response)).toBe(`${origin}/?account=wechat-error`)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(location(await finish(attempt.state, attempt.cookie))).toBe(`${origin}/?account=wechat-error`)
  })
  it("consumes provider failures without exposing nested URL secrets or allowing retry", async () => {
    exchange.mockRejectedValueOnce(Object.assign(new Error("https://api.weixin.qq.com/?secret=private-app-secret&code=valid-code"), { cause: { token: "provider-access-token" } }))
    const attempt = await start()
    const response = await finish(attempt.state, attempt.cookie)
    expect(location(response)).toBe(`${origin}/?account=wechat-error`)
    for (const secret of ["private-app-secret", "valid-code", "provider-access-token"]) expect(await response.clone().text()).not.toContain(secret)
    expect(location(await finish(attempt.state, attempt.cookie))).toBe(`${origin}/?account=wechat-error`)
    expect(exchange).toHaveBeenCalledTimes(1)
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(0)
  })
  it("scopes OpenID by AppID and never merges identities through optional UnionID", async () => {
    exchange.mockResolvedValue({ openId: "same-openid", unionId: "shared-union-id" })
    const first = await start()
    await finish(first.state, first.cookie)
    config.wechat = { ...config.wechat!, appId: "second-app" }
    const second = await start()
    await finish(second.state, second.cookie)
    exchange.mockResolvedValue({ openId: "other-openid", unionId: "shared-union-id" })
    const third = await start()
    await finish(third.state, third.cookie)
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(3)
    const identities = await store.all("SELECT identifier, union_id FROM account_identities")
    expect(identities).toHaveLength(3)
    expect(new Set(identities.map(x => x.identifier)).size).toBe(3)
    expect(identities.every(x => x.union_id === "shared-union-id")).toBe(true)
  })
})

describe("weChat binding", () => {
  it("requires a current account at start", async () => {
    expect((await request(createWechatStartHandler(flow, () => config), "/api/account/wechat/start", "", { purpose: "bind" })).status).toBe(401)
    expect(await store.all("SELECT * FROM wechat_states")).toHaveLength(0)
  })
  it.each(["logout", "different-account", "expired"])("rejects binding after %s without logging the browser in", async (failure) => {
    const owner = await accountCookie("owner")
    const attempt = await start("bind", owner)
    let cookie = `${owner}; ${attempt.cookie}`
    if (failure === "logout") await store.run("DELETE FROM account_sessions")
    if (failure === "expired") now += 60_000
    if (failure === "different-account") cookie = `${await accountCookie("other")}; ${attempt.cookie}`
    const response = await finish(attempt.state, cookie)
    expect(location(response)).toBe(`${origin}/?account=wechat-error`)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(0)
    expect(exchange).not.toHaveBeenCalled()
  })
  it("checks binding account again after code exchange so logout during provider access cannot bind", async () => {
    const owner = await accountCookie("owner")
    const attempt = await start("bind", owner)
    exchange.mockImplementationOnce(async () => {
      await store.run("DELETE FROM account_sessions")
      return { openId: "open-id" }
    })
    expect(location(await finish(attempt.state, `${owner}; ${attempt.cookie}`))).toBe(`${origin}/?account=wechat-error`)
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(0)
  })
  it("binds only the initiating account and later logs into that account without a merge", async () => {
    const owner = await accountCookie("owner")
    const attempt = await start("bind", owner)
    const response = await finish(attempt.state, `${owner}; ${attempt.cookie}`)
    expect(location(response)).toBe(`${origin}/?account=wechat-success`)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await store.all("SELECT account_id FROM account_identities")).toEqual([{ account_id: "owner" }])
    const login = await start()
    await finish(login.state, login.cookie)
    expect(await store.all("SELECT id FROM accounts")).toEqual([{ id: "owner" }])
    expect(await store.all("SELECT account_id FROM account_sessions")).toEqual([{ account_id: "owner" }, { account_id: "owner" }])
  })
  it("does not transfer an identity when different accounts bind concurrently", async () => {
    const a = await accountCookie("a")
    const b = await accountCookie("b")
    const first = await start("bind", a)
    const second = await start("bind", b)
    const results = await Promise.all([finish(first.state, `${a}; ${first.cookie}`), finish(second.state, `${b}; ${second.cookie}`)])
    expect(results.map(location).sort()).toEqual([`${origin}/?account=wechat-conflict`, `${origin}/?account=wechat-success`])
    const winner = location(results[0])?.endsWith("success") ? "a" : "b"
    expect(await store.all("SELECT account_id FROM account_identities")).toEqual([{ account_id: winner }])
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(2)
  })
})

describe("weChat official code exchange adapter", () => {
  it("sends only the official server-side grant and returns OpenID with optional UnionID", async () => {
    let captured: URL | undefined
    let redirect: RequestInit["redirect"]
    const providerFetch: typeof fetch = async (input, init) => {
      captured = new URL(String(input))
      redirect = init?.redirect
      return Response.json({ openid: "provider-openid", unionid: "provider-unionid", access_token: "must-never-return", expires_in: 7200, scope: "snsapi_login" })
    }
    const exchangeCode = createWechatCodeExchange({ config: () => config, fetch: providerFetch })
    expect(await exchangeCode("one-use-code")).toEqual({ openId: "provider-openid", unionId: "provider-unionid" })
    expect(captured!.origin + captured!.pathname).toBe("https://api.weixin.qq.com/sns/oauth2/access_token")
    expect(redirect).toBe("error")
    expect(Object.fromEntries(captured!.searchParams)).toEqual({ appid: "website-app", secret: "private-app-secret", code: "one-use-code", grant_type: "authorization_code" })
    const noUnion = createWechatCodeExchange({ config: () => config, fetch: async () => Response.json({ openid: "only-openid", access_token: "token", expires_in: 7200, scope: "snsapi_login" }) })
    expect(await noUnion("code")).toEqual({ openId: "only-openid" })
  })
  it.each(["rejected", "http", "malformed", "missing-token", "transport"])("rejects %s responses with a fresh sanitized error", async (failure) => {
    const providerFetch: typeof fetch = async () => {
      if (failure === "transport") throw Object.assign(new Error("GET https://api.weixin.qq.com?secret=private-app-secret&code=one-use-code"), { cause: "nested-secret" })
      if (failure === "malformed") return new Response("not JSON")
      if (failure === "http") return Response.json({ openid: "openid", access_token: "token" }, { status: 503 })
      if (failure === "missing-token") return Response.json({ openid: "openid" })
      return Response.json({ errcode: 40029, errmsg: "private-app-secret one-use-code" })
    }
    const exchangeCode = createWechatCodeExchange({ config: () => config, fetch: providerFetch })
    const error = await exchangeCode("one-use-code").catch(error => error)
    expect(error.statusCode).toBe(502)
    for (const secret of ["private-app-secret", "one-use-code", "nested-secret"]) expect(String(error) + JSON.stringify(error) + JSON.stringify(error.cause)).not.toContain(secret)
  })
})
