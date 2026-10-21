import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { createApp, defineEventHandler, toWebHandler } from "h3"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { AccountStore } from "../server/account/store"
import { getAccountConfig, publicAccountConfig } from "../server/account/config"
import { createAccountSessionService } from "../server/account/session"
import { createPhoneService } from "../server/account/phone"
import { createWechatFlow } from "../server/account/wechat-flow"
import { createPreferencesHandler } from "../server/api/account/preferences"
import { createHistoryHandler } from "../server/api/account/history"
import { createHistoryDeleteHandler } from "../server/api/account/history/delete.post"
import { createPhoneSendHandler } from "../server/api/account/phone/send.post"
import { createPhoneVerifyHandler } from "../server/api/account/phone/verify.post"
import { createWechatStartHandler } from "../server/api/account/wechat/start.post"
import { connectAccountLifecycle } from "../shared/account-lifecycle"
import { AccountClientController, ColumnRestoration, createAccountRequest } from "../shared/account-client-state"

const origin = "https://news.example"
const config = () => getAccountConfig({ ACCOUNT_ENABLED: "true", AUTH_BASE_URL: origin, AUTH_SECRET: "test-private-key-at-least-thirty-two-characters", SMS_SECRET_ID: "id", SMS_SECRET_KEY: "key", SMS_SDK_APP_ID: "app", SMS_SIGN_NAME: "sign", SMS_TEMPLATE_ID: "template", TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret", WECHAT_APP_ID: "app", WECHAT_APP_SECRET: "secret" })
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let sessions: ReturnType<typeof createAccountSessionService>
let handler: ReturnType<typeof toWebHandler>
let cookie: string
let cookies: Record<string, string>
let sent: string[]
let now: number
let clients: AccountClientController[]
let calls: { path: string, status: number }[]
let cleanups: (() => void)[]
const reading = (id: string) => ({ requestId: `reading-${id}`, historyVersion: 0, sourceId: "baidu" as const, title: `${id} private`, url: `https://example.com/${id}` })
const bindInput = { phone: "13900139000", turnstileToken: "valid", purpose: "bind" }

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  for (const file of ["0001_accounts.sql", "0002_phone_challenge_label.sql", "0003_portal_layout.sql"]) await db.exec(readFileSync(`migrations/${file}`, "utf8"))
  store = new AccountStore(db)
  now = Date.now()
  sessions = createAccountSessionService({ config, store: () => store, now: () => now })
  cookies = {}
  sent = []
  clients = []
  calls = []
  cleanups = []
  for (const id of ["A", "B"]) {
    await store.createAccount(id)
    await store.addReading(id, reading(id), now)
    const response = await toWebHandler(createApp().use(defineEventHandler(async (event) => {
      await sessions.createAccountSession(event, id)
      return {}
    })))(new Request(origin))
    cookies[id] = response.headers.get("set-cookie")!.split(";")[0]
  }
  cookie = cookies.A
  const deps = { config, store: () => store, sessions }
  const phone = createPhoneService({ ...deps, now: () => now, sendSms: async (_phone, code) => {
    sent.push(code)
  }, verifyTurnstile: async () => {} })
  const flow = createWechatFlow({ ...deps, now: () => now, exchange: async () => ({ openId: "test" }) })
  const app = createApp()
    .use("/config", defineEventHandler(() => publicAccountConfig(config())))
    .use("/session", defineEventHandler(event => sessions.getSession(event)))
    .use("/preferences", createPreferencesHandler(deps))
    .use("/history/delete", createHistoryDeleteHandler(deps))
    .use("/history", createHistoryHandler(deps))
    .use("/logout", defineEventHandler(async (event) => {
      await sessions.revokeAccountSession(event)
      return { ok: true }
    }))
    .use("/phone/send", createPhoneSendHandler({ ...deps, phone }))
    .use("/phone/verify", createPhoneVerifyHandler({ ...deps, phone }))
    .use("/wechat/start", createWechatStartHandler(flow, config))
  handler = toWebHandler(app)
})
afterEach(async () => {
  for (const cleanup of cleanups) cleanup()
  for (const client of clients) client.dispose()
  await db.dispose()
})
function raw(path: string, method = "GET", body?: unknown, identity: string | null = "A", requestCookie = cookie) {
  return handler(new Request(`${origin}${path}`, { method, headers: { "cookie": requestCookie, origin, "content-type": "application/json", ...(identity === null ? {} : { "x-account-identity": identity }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
}
async function client(fixedCookie?: string, afterResponse?: (path: string) => void) {
  const request = createAccountRequest(async (url, init) => {
    const path = String(url).replace("/api/account", "")
    const headers = new Headers(init?.headers)
    headers.set("cookie", fixedCookie ?? cookie)
    headers.set("origin", origin)
    const response = await handler(new Request(`${origin}${path}`, { ...init, headers }))
    calls.push({ path, status: response.status })
    afterResponse?.(path)
    return response
  })
  const controller = new AccountClientController({ request, guest: { focus: [], theme: "dark", column: "hottest" } })
  clients.push(controller)
  await controller.initialize()
  return controller
}

// Removing the request identity guard would expose B data or mutate B from A's live tab.
describe("same-origin shared Cookie with real H3 SQLite and client transport", () => {
  it.each([
    ["/preferences", "GET", undefined],
    ["/preferences", "PATCH", { version: 0, patch: { theme: "light" } }],
    ["/history", "GET", undefined],
    ["/history", "POST", reading("stale-A")],
    ["/history/delete", "POST", {}],
    ["/logout", "POST", {}],
    ["/phone/send", "POST", bindInput],
    ["/phone/verify", "POST", { challengeId: "challenge-id", code: "123456" }],
    ["/wechat/start", "POST", { purpose: "bind" }],
  ])("rejects stale identity before account work: %s %s", async (path, method, body) => {
    cookie = cookies.B
    const response = await raw(path as string, method as string, body)
    expect(response.status).toBe(412)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await response.text()).not.toContain("B private")
    expect((await store.getPreferences("B"))?.version).toBe(0)
    expect((await store.getHistory("B"))?.entries.map(e => e.title)).toEqual(["B private"])
    expect(await store.all("SELECT * FROM login_challenges")).toHaveLength(0)
    expect(await store.all("SELECT * FROM wechat_states")).toHaveLength(0)
    expect(await store.all("SELECT * FROM account_sessions")).toHaveLength(2)
    expect(sent).toHaveLength(0)
  })
  it.each([
    ["/preferences", "GET", undefined],
    ["/preferences", "PATCH", { version: 0, patch: { theme: "light" } }],
    ["/history", "GET", undefined],
    ["/history", "POST", reading("missing-identity")],
    ["/history/delete", "POST", {}],
    ["/logout", "POST", {}],
    ["/phone/send", "POST", bindInput],
    ["/phone/verify", "POST", { challengeId: "unused", code: "123456" }],
    ["/wechat/start", "POST", { purpose: "bind" }],
  ])("fails closed for an omitted assertion: %s %s", async (path, method, body) => {
    const response = await raw(path as string, method as string, body, null)
    expect(response.status).toBe(412)
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await response.text()).not.toContain("snapshot")
  })
  it("refuses to consume a real B phone binding challenge from a stale A interface", async () => {
    cookie = cookies.B
    const started = await raw("/phone/send", "POST", bindInput, "B")
    const { challengeId } = await started.json() as { challengeId: string }
    const browserCookie = started.headers.get("set-cookie")!.split(";")[0]
    const verification = { challengeId, code: sent[0] }
    const refused = await raw("/phone/verify", "POST", verification, "A", `${cookie}; ${browserCookie}`)
    expect(refused.status).toBe(412)
    expect((await store.get("SELECT consumed_at FROM login_challenges WHERE id = ?", [challengeId]))?.consumed_at).toBeNull()
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(0)
    expect((await raw("/phone/verify", "POST", verification, "B", `${cookie}; ${browserCookie}`)).status).toBe(200)
    expect((await store.all("SELECT account_id FROM account_identities"))[0].account_id).toBe("B")
  })
  it("requires the identity assertion but never uses it to authenticate or select an account", async () => {
    expect((await raw("/preferences", "GET", undefined, null)).status).toBe(412)
    expect((await raw("/preferences", "GET", undefined, "B")).status).toBe(412)
    expect((await raw("/preferences", "GET", undefined, "A", "")).status).toBe(401)
    expect((await raw("/session", "GET", undefined, null)).status).toBe(200)
  })
  it("guards the gap between session discovery and personal reads when the Cookie changes mid-refresh", async () => {
    let switched = false
    const tab = await client(undefined, (path) => {
      if (path === "/session" && !switched) {
        switched = true
        cookie = cookies.B
      }
    })
    expect(tab.getSnapshot().user?.account.id).toBe("B")
    expect(tab.getSnapshot().history.entries.map(e => e.title)).toEqual(["B private"])
    expect(calls.filter(call => call.status === 412)).toHaveLength(2)
    expect((await store.getPreferences("B"))?.version).toBe(0)
  })
  it.each([0, 1])("discards A preferences instead of rebasing to B at version %s without any notification", async (version) => {
    const oldTab = await client()
    const otherTab = await client()
    expect(otherTab.getSnapshot().user?.account.id).toBe("A")
    if (version) await store.updatePreferences("B", 0, { focus: ["weibo"] })
    cookie = cookies.B
    await oldTab.updatePreferences({ theme: "light", focus: ["baidu"] })
    await oldTab.retry()
    expect(oldTab.getSnapshot().user?.account.id).toBe("B")
    expect(oldTab.getSnapshot().history.entries.map(e => e.title)).toEqual(["B private"])
    expect((await store.getPreferences("B"))?.preferences).toEqual({ focus: version ? ["weibo"] : [], theme: "auto", column: "hottest" })
    expect(calls.filter(c => c.path === "/preferences" && c.status === 412)).toHaveLength(1)
  })
  it.each(["read", "write", "delete", "logout", "phone-send", "phone-verify", "wechat-start"])("reconfirms and discards stale display after %s even with notification absent", async (action) => {
    const oldTab = await client()
    cookie = cookies.B
    if (action === "read") await oldTab.loadHistory()
    if (action === "write") await oldTab.recordReading(reading("stale-A"))
    if (action === "delete") expect(await oldTab.deleteHistory()).toBe(false)
    if (action === "logout") await oldTab.logout()
    if (action === "phone-send") await expect(oldTab.sendOTP({ ...bindInput, purpose: "bind" })).rejects.toMatchObject({ status: 412 })
    if (action === "phone-verify") await expect(oldTab.bindPhone({ challengeId: "unused", code: "123456" })).rejects.toMatchObject({ status: 412 })
    if (action === "wechat-start") await expect(oldTab.startWechat("bind")).rejects.toMatchObject({ status: 412 })
    expect(oldTab.getSnapshot().user?.account.id).toBe("B")
    expect(oldTab.getSnapshot().history.entries.map(e => e.title)).toEqual(["B private"])
    expect((await store.getHistory("B"))?.entries.map(e => e.title)).toEqual(["B private"])
    expect(await store.all("SELECT * FROM account_sessions")).toHaveLength(2)
    await oldTab.retry()
    expect((await store.getHistory("B"))?.entries.map(e => e.title)).toEqual(["B private"])
  })
  it("allows same-account independent sessions and valid phone/wechat binding", async () => {
    const first = await client(cookies.A)
    const independent = await toWebHandler(createApp().use(defineEventHandler(async (event) => {
      await sessions.createAccountSession(event, "A")
      return {}
    })))(new Request(origin))
    const second = await client(independent.headers.get("set-cookie")!.split(";")[0])
    await first.updatePreferences({ theme: "dark" })
    await second.updatePreferences({ focus: ["baidu"] })
    expect((await store.getPreferences("A"))?.preferences).toEqual({ theme: "dark", focus: ["baidu"], column: "hottest" })
    const response = await raw("/phone/send", "POST", bindInput)
    expect(response.status).toBe(200)
    const browserCookie = response.headers.get("set-cookie")!.split(";")[0]
    const challenge = await response.json() as { challengeId: string }
    expect((await raw("/phone/verify", "POST", { challengeId: challenge.challengeId, code: sent[0] }, "A", `${cookie}; ${browserCookie}`)).status).toBe(200)
    // Verification rotates the session; another independent valid session remains supported by identity.
    const sessionResponse = await toWebHandler(createApp().use(defineEventHandler(async (event) => {
      await sessions.createAccountSession(event, "A")
      return {}
    })))(new Request(origin))
    cookie = sessionResponse.headers.get("set-cookie")!.split(";")[0]
    expect((await raw("/wechat/start", "POST", { purpose: "bind" })).status).toBe(200)
    expect((await store.all("SELECT account_id FROM wechat_states"))[0].account_id).toBe("A")
  })
  it("renews the same browser Cookie near expiry and keeps overlapping challenges usable", async () => {
    cookie = ""
    const login = { ...bindInput, purpose: "login" }
    const first = await raw("/phone/send", "POST", login, null)
    const browserCookie = first.headers.get("set-cookie")!.split(";")[0]
    now += 26 * 60_000
    const second = await raw("/phone/send", "POST", login, null, browserCookie)
    const secondChallenge = await second.json() as { challengeId: string }
    expect(second.headers.get("set-cookie")).toContain(`${browserCookie}; Max-Age=1800`)
    now += 61_000
    const third = await raw("/phone/send", "POST", { ...login, phone: "13800138000" }, null, browserCookie)
    expect(third.headers.get("set-cookie")).toContain(browserCookie)
    const thirdChallenge = await third.json() as { challengeId: string }
    now += 180_000 // Beyond the original Cookie's 30 minutes, both fresh challenges still valid.
    expect((await raw("/phone/verify", "POST", { challengeId: secondChallenge.challengeId, code: sent[1] }, null, browserCookie)).status).toBe(200)
    expect((await raw("/phone/verify", "POST", { challengeId: thirdChallenge.challengeId, code: sent[2] }, null, browserCookie)).status).toBe(200)
  })
})

describe("column restoration attached to real controller identity lifetimes", () => {
  function connectColumn(controller: AccountClientController, initialPath = "/") {
    const restoration = new ColumnRestoration(initialPath)
    let path = initialPath
    const jumps: string[] = []
    const sync = () => {
      const snapshot = controller.getSnapshot()
      const decision = restoration.updateAccount(path, snapshot)
      if (decision.restore) {
        path = `/c/${decision.restore}`
        jumps.push(path)
        restoration.updateAccount(path, snapshot)
      }
      if (decision.save) void controller.updatePreferences({ column: decision.save })
    }
    controller.subscribe(sync)
    sync()
    return { jumps, path: () => path, navigate: (next: string) => {
      path = next
      sync()
    } }
  }
  it("restores guest root to logged-in tech and A logout B without treating automatic routes as deep links", async () => {
    cookie = ""
    const tab = await client()
    const route = connectColumn(tab)
    await store.updatePreferences("A", 0, { column: "finance" })
    await store.updatePreferences("B", 0, { column: "tech" })
    cookie = cookies.A
    await tab.refreshSession()
    expect(route.path()).toBe("/c/finance")
    await tab.logout()
    cookie = cookies.B
    await tab.refreshSession()
    expect(route.path()).toBe("/c/tech")
    await tab.refreshSession()
    await tab.updatePreferences({ theme: "dark" })
    expect(route.jumps.filter(path => path === "/c/tech")).toHaveLength(1)
  })
  it.each(["deep-link", "during-login"])("preserves explicit navigation: %s", async (mode) => {
    cookie = ""
    const tab = await client()
    const route = connectColumn(tab, mode === "deep-link" ? "/c/finance" : "/")
    await store.updatePreferences("B", 0, { column: "tech" })
    cookie = cookies.B
    const login = tab.refreshSession()
    if (mode === "during-login") route.navigate("/c/finance")
    await login
    await tab.retry()
    expect(route.path()).toBe("/c/finance")
    expect(route.jumps).toEqual([])
    expect((await store.getPreferences("B"))?.preferences.column).toBe("finance")
  })
})

describe("actual browser signal connection with native EventTarget and BroadcastChannel", () => {
  function connect(controller: AccountClientController, channelAvailable = true) {
    const windowTarget = new EventTarget()
    const documentTarget = Object.assign(new EventTarget(), { visibilityState: "visible" })
    cleanups.push(connectAccountLifecycle(controller, windowTarget, documentTarget, channelAvailable
      ? () => new BroadcastChannel("jingman-account-identity")
      : () => {
          throw new Error("unavailable")
        }))
    return { windowTarget, documentTarget }
  }
  it("propagates successful logout and subsequent login discovery with a sensitive-value-free notification", async () => {
    const a = await client()
    const b = await client()
    connect(a)
    connect(b)
    const observed: unknown[] = []
    const observer = new BroadcastChannel("jingman-account-identity")
    observer.onmessage = (event) => {
      observed.push((event as { data: unknown }).data)
    }
    cleanups.push(() => observer.close())
    await b.logout()
    await expect.poll(() => a.getSnapshot().status).toBe("guest")
    cookie = cookies.B
    await b.initialize() // The returning login page discovers its new Cookie.
    await expect.poll(() => a.getSnapshot().user?.account.id).toBe("B")
    expect(observed.length).toBeGreaterThan(0)
    expect(observed.every(value => value === "identity-changed")).toBe(true)
    expect(a.getSnapshot().history.entries.map(e => e.title)).toEqual(["B private"])
  })
  it.each(["focus", "pageshow", "visibilitychange"])("reconfirms on %s when notifications are unavailable", async (eventName) => {
    const tab = await client()
    const browser = connect(tab, false)
    cookie = cookies.B
    if (eventName === "visibilitychange") browser.documentTarget.dispatchEvent(new Event(eventName))
    else browser.windowTarget.dispatchEvent(new Event(eventName))
    await expect.poll(() => tab.getSnapshot().status === "authenticated" && tab.getSnapshot().user?.account.id).toBe("B")
    expect(tab.getSnapshot().history.entries.map(e => e.title)).toEqual(["B private"])
    expect((await store.getPreferences("B"))?.version).toBe(0)
  })
  it("ignores hidden visibility, removes listeners, and tolerates delayed signals after server rejection", async () => {
    const tab = await client()
    const browser = connect(tab)
    browser.documentTarget.visibilityState = "hidden"
    cookie = cookies.B
    browser.documentTarget.dispatchEvent(new Event("visibilitychange"))
    expect(tab.getSnapshot().user?.account.id).toBe("A")
    await tab.updatePreferences({ theme: "light" })
    const sender = new BroadcastChannel("jingman-account-identity")
    cleanups.push(() => sender.close())
    const beforeSignal = calls.length
    sender.postMessage("identity-changed")
    await expect.poll(() => calls.length > beforeSignal && tab.getSnapshot().status === "authenticated" && tab.getSnapshot().user?.account.id).toBe("B")
    expect((await store.getPreferences("B"))?.preferences.theme).toBe("auto")
    cleanups[0]()
    cookie = cookies.A
    browser.windowTarget.dispatchEvent(new Event("focus"))
    expect(tab.getSnapshot().user?.account.id).toBe("B")
  })
})

describe("binding intents belong to the UI lifetime that opened them", () => {
  it.each(["send", "bind", "login", "wechat"])("rejects a retained %s callback after a notified A to B transition", async (action) => {
    const tab = await client()
    const openedGeneration = tab.getSnapshot().generation
    cookie = cookies.B
    await tab.reconfirmSession()
    expect(tab.getSnapshot().user?.account.id).toBe("B")
    const before = calls.length
    const verification = { challengeId: "old-dialog", code: "123456" }
    const operation = action === "send"
      ? tab.sendOTP({ ...bindInput, purpose: "bind" }, openedGeneration)
      : action === "bind"
        ? tab.bindPhone(verification, openedGeneration)
        : action === "login"
          ? tab.loginPhone(verification, openedGeneration)
          : tab.startWechat("bind", openedGeneration)
    await expect(operation).rejects.toMatchObject({ status: 412 })
    expect(calls).toHaveLength(before)
    expect(await store.all("SELECT * FROM login_challenges")).toHaveLength(0)
    expect(await store.all("SELECT * FROM wechat_states")).toHaveLength(0)
  })
})
