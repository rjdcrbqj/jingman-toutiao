import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createApp, toWebHandler } from "h3"
import type { EventHandler } from "h3"
import type { PhoneAction } from "../server/account/providers/turnstile"
import { AccountStore } from "../server/account/store"
import { getAccountConfig } from "../server/account/config"
import { hmacDigest, sha256 } from "../server/account/security"
import { createPhoneService, normalizePhone } from "../server/account/phone"
import { createPhoneSendHandler } from "../server/api/account/phone/send.post"
import { createPhoneVerifyHandler } from "../server/api/account/phone/verify.post"
import { ACCOUNT_SESSION_COOKIE, createAccountSessionService } from "../server/account/session"

const origin = "https://news.example"
const config = getAccountConfig({ ACCOUNT_ENABLED: "true", AUTH_BASE_URL: origin, AUTH_SECRET: "a-private-test-secret-with-32-characters", SMS_SECRET_ID: "id", SMS_SECRET_KEY: "key", SMS_SDK_APP_ID: "app", SMS_SIGN_NAME: "sign", SMS_TEMPLATE_ID: "template", TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" })
const context = { browserToken: "a".repeat(64), ip: "192.0.2.1" }
let db: ReturnType<typeof createDatabase>
let store: AccountStore
let now: number
let sent: { phone: string, code: string }[]
let sendSms: ReturnType<typeof vi.fn<(phone: string, code: string) => Promise<void>>>
let verifyTurnstile: ReturnType<typeof vi.fn<(token: string, ip: string, action: PhoneAction) => Promise<void>>>
let service: ReturnType<typeof createPhoneService>
const input = { phone: "13800138000", turnstileToken: "valid", purpose: "login" as const }

beforeEach(async () => {
  db = createDatabase(sqlite({ name: ":memory:" }))
  await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
  await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
  await db.exec(readFileSync("migrations/0002_phone_challenge_label.sql", "utf8"))
  store = new AccountStore(db)
  now = Date.UTC(2026, 9, 20, 4)
  sent = []
  sendSms = vi.fn(async (phone: string, code: string) => {
    sent.push({ phone, code })
  })
  verifyTurnstile = vi.fn(async () => {})
  service = createPhoneService({ config: () => config, store: () => store, now: () => now, sendSms, verifyTurnstile })
})
afterEach(async () => {
  await db.dispose()
})

describe("phone OTP with real SQLite", () => {
  it("normalizes only mainland +86 numbers", () => {
    expect(normalizePhone("138 0013 8000")).toBe("+8613800138000")
    expect(normalizePhone("+86 13800138000")).toBe("+8613800138000")
    for (const phone of ["+12125551234", "8613800138000", "12800138000", "13800138000<script>"])
      expect(() => normalizePhone(phone)).toThrow()
  })
  it("persists only HMACs/masked phone, consumes once and reuses identity on later login", async () => {
    const challenge = await service.sendPhoneChallenge(input, context)
    expect(challenge.retryAfter).toBe(60)
    expect(sent[0].phone).toBe("+8613800138000")
    expect(sent[0].code).toMatch(/^\d{6}$/)
    const dump = JSON.stringify(await store.all("SELECT * FROM login_challenges"))
    expect(dump).not.toContain(sent[0].code)
    expect(dump).not.toContain("13800138000")
    const result = await service.verifyPhoneChallenge({ challengeId: challenge.challengeId, code: sent[0].code }, context)
    expect(await store.getAccount(result.accountId)).not.toBeNull()
    expect((await store.all("SELECT masked_phone FROM account_identities"))[0].masked_phone).toBe("138****8000")
    await expect(service.verifyPhoneChallenge({ challengeId: challenge.challengeId, code: sent[0].code }, context)).rejects.toMatchObject({ statusCode: 400 })
    now += 60_000
    const second = await service.sendPhoneChallenge(input, context)
    expect(await service.verifyPhoneChallenge({ challengeId: second.challengeId, code: sent[1].code }, context)).toEqual(result)
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(1)
  })
  it("rejects after five wrong attempts, at expiry, and from another browser", async () => {
    const first = await service.sendPhoneChallenge(input, context)
    const correct = sent[0].code
    const wrong = correct === "000000" ? "111111" : "000000"
    await expect(service.verifyPhoneChallenge({ challengeId: first.challengeId, code: correct }, { ...context, browserToken: "b".repeat(64) })).rejects.toMatchObject({ statusCode: 400 })
    for (let i = 0; i < 5; i++) await expect(service.verifyPhoneChallenge({ challengeId: first.challengeId, code: wrong }, context)).rejects.toMatchObject({ statusCode: 400 })
    await expect(service.verifyPhoneChallenge({ challengeId: first.challengeId, code: correct }, context)).rejects.toMatchObject({ statusCode: 400 })
    now += 60_000
    const second = await service.sendPhoneChallenge(input, context)
    now += 300_000
    await expect(service.verifyPhoneChallenge({ challengeId: second.challengeId, code: sent[1].code }, context)).rejects.toMatchObject({ statusCode: 400 })
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(0)
  })
  it("atomically accepts one concurrent send and one concurrent verification", async () => {
    const sends = await Promise.allSettled(Array.from({ length: 12 }, () => service.sendPhoneChallenge(input, context)))
    const accepted = sends.filter(x => x.status === "fulfilled")
    expect(accepted).toHaveLength(1)
    expect(sends.filter(x => x.status === "rejected" && x.reason.statusCode === 429)).toHaveLength(11)
    expect(sent).toHaveLength(1)
    const challengeId = (accepted[0] as PromiseFulfilledResult<{ challengeId: string }>).value.challengeId
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => service.verifyPhoneChallenge({ challengeId, code: sent[0].code }, context)))
    expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1)
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(1)
  })
  it("enforces phone hourly five and daily ten with fixed Shanghai day windows", async () => {
    for (let i = 0; i < 5; i++) {
      await service.sendPhoneChallenge(input, context)
      now += 60_000
    }
    await expect(service.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 429 })
    now += 3_600_000
    for (let i = 0; i < 5; i++) {
      await service.sendPhoneChallenge(input, context)
      now += 60_000
    }
    now += 3_600_000
    await expect(service.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 429 })
    now = Date.UTC(2026, 9, 20, 16)
    await expect(service.sendPhoneChallenge(input, context)).resolves.toMatchObject({ retryAfter: 60 })
  })
  it("enforces IP hourly twenty with no partial quota occupation", async () => {
    for (let i = 0; i < 20; i++) await service.sendPhoneChallenge({ ...input, phone: `1390000${String(i).padStart(4, "0")}` }, context)
    await expect(service.sendPhoneChallenge({ ...input, phone: "13900009999" }, context)).rejects.toMatchObject({ statusCode: 429 })
    const phoneHash = await hmacDigest(config.secret, "phone:+8613900009999")
    expect(await store.all("SELECT * FROM login_challenges WHERE phone_hash = ?", [phoneHash])).toHaveLength(0)
  })
  it("enforces IP daily100 and global daily500 across independent hourly windows", async () => {
    for (let i = 0; i < 100; i++) {
      if (i > 0 && i % 20 === 0) now += 3_600_000
      await service.sendPhoneChallenge({ ...input, phone: `1390000${String(i).padStart(4, "0")}` }, context)
    }
    now += 3_600_000
    await expect(service.sendPhoneChallenge({ ...input, phone: "13900009999" }, context)).rejects.toMatchObject({ statusCode: 429 })
    for (let i = 100; i < 500; i++) await service.sendPhoneChallenge({ ...input, phone: `1390000${String(i).padStart(4, "0")}` }, { ...context, ip: `198.51.${Math.floor(i / 100)}.${i % 100}` })
    await expect(service.sendPhoneChallenge({ ...input, phone: "13900009998" }, { ...context, ip: "198.51.100.2" })).rejects.toMatchObject({ statusCode: 429 })
    expect(sent).toHaveLength(500)
  })
  it("fails closed without configuration/Turnstile, and keeps failed-send quota without usable OTP", async () => {
    const disabled = createPhoneService({ config: () => ({ ...config, sms: undefined }), store: () => store, sendSms, verifyTurnstile })
    await expect(disabled.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 503 })
    verifyTurnstile.mockRejectedValueOnce(new Error("provider secret details"))
    await expect(service.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 400 })
    expect(await store.all("SELECT * FROM login_challenges")).toHaveLength(0)
    sendSms.mockImplementationOnce(async (phone: string, code: string) => {
      sent.push({ phone, code })
      throw new Error("secret failure")
    })
    await expect(service.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 502 })
    const row = (await store.all("SELECT * FROM login_challenges"))[0]
    await expect(service.verifyPhoneChallenge({ challengeId: row.id as string, code: sent[0].code }, context)).rejects.toMatchObject({ statusCode: 400 })
    await expect(service.sendPhoneChallenge(input, context)).rejects.toMatchObject({ statusCode: 429 })
    expect(sent).toHaveLength(1)
  })
  it("requires an authenticated binding account at send and verify and never transfers identities", async () => {
    await store.createAccount("a")
    await store.createAccount("b")
    await expect(service.sendPhoneChallenge({ ...input, purpose: "bind" }, context)).rejects.toMatchObject({ statusCode: 401 })
    const bound = await service.sendPhoneChallenge({ ...input, purpose: "bind" }, { ...context, accountId: "a" })
    await expect(service.verifyPhoneChallenge({ challengeId: bound.challengeId, code: sent[0].code }, context)).rejects.toMatchObject({ statusCode: 401 })
    await expect(service.verifyPhoneChallenge({ challengeId: bound.challengeId, code: sent[0].code }, { ...context, accountId: "b" })).rejects.toMatchObject({ statusCode: 403 })
    expect(await service.verifyPhoneChallenge({ challengeId: bound.challengeId, code: sent[0].code }, { ...context, accountId: "a" })).toEqual({ accountId: "a" })
    now += 60_000
    const conflict = await service.sendPhoneChallenge({ ...input, purpose: "bind" }, { ...context, accountId: "b" })
    await expect(service.verifyPhoneChallenge({ challengeId: conflict.challengeId, code: sent[1].code }, { ...context, accountId: "b" })).rejects.toMatchObject({ statusCode: 409 })
    expect((await store.all("SELECT account_id FROM account_identities"))).toEqual([{ account_id: "a" }])
  })
  it("resolves concurrent verified logins to the same identity with no orphan accounts", async () => {
    const a = await service.sendPhoneChallenge(input, context)
    now += 60_000
    const b = await service.sendPhoneChallenge(input, { ...context, browserToken: "b".repeat(64) })
    const result = await Promise.all([service.verifyPhoneChallenge({ challengeId: a.challengeId, code: sent[0].code }, context), service.verifyPhoneChallenge({ challengeId: b.challengeId, code: sent[1].code }, { ...context, browserToken: "b".repeat(64) })])
    expect(result[0]).toEqual(result[1])
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(1)
    expect(await store.all("SELECT * FROM account_preferences")).toHaveLength(1)
  })
  it("keeps an in-flight send unusable until the provider succeeds", async () => {
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    let started!: () => void
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve
    })
    sendSms.mockImplementationOnce(async (phone, code) => {
      sent.push({ phone, code })
      started()
      await pending
    })
    const sending = service.sendPhoneChallenge(input, context)
    await startedPromise
    const { id } = (await store.all<{ id: string }>("SELECT id FROM login_challenges"))[0]
    await expect(service.verifyPhoneChallenge({ challengeId: id, code: sent[0].code }, context)).rejects.toMatchObject({ statusCode: 400 })
    release()
    await sending
    await expect(service.verifyPhoneChallenge({ challengeId: id, code: sent[0].code }, context)).resolves.toHaveProperty("accountId")
  })
  it("does not transfer an identity when two accounts bind concurrently", async () => {
    await store.createAccount("a")
    await store.createAccount("b")
    const a = await service.sendPhoneChallenge({ ...input, purpose: "bind" }, { ...context, accountId: "a" })
    now += 60_000
    const b = await service.sendPhoneChallenge({ ...input, purpose: "bind" }, { ...context, accountId: "b" })
    const results = await Promise.allSettled([
      service.verifyPhoneChallenge({ challengeId: a.challengeId, code: sent[0].code }, { ...context, accountId: "a" }),
      service.verifyPhoneChallenge({ challengeId: b.challengeId, code: sent[1].code }, { ...context, accountId: "b" }),
    ])
    expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1)
    expect(results.filter(x => x.status === "rejected" && x.reason.statusCode === 409)).toHaveLength(1)
    expect(await store.all("SELECT * FROM account_identities")).toHaveLength(1)
    const winner = results.find(x => x.status === "fulfilled") as PromiseFulfilledResult<{ accountId: string }>
    expect((await store.all("SELECT account_id FROM account_identities"))[0].account_id).toBe(winner.value.accountId)
  })
  it("atomically guards shared IP quota across different phone numbers", async () => {
    for (let i = 0; i < 19; i++) await service.sendPhoneChallenge({ ...input, phone: `1390000${String(i).padStart(4, "0")}` }, context)
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => service.sendPhoneChallenge({ ...input, phone: `1390001${String(i).padStart(4, "0")}` }, context)))
    expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1)
    expect(results.filter(x => x.status === "rejected" && x.reason.statusCode === 429)).toHaveLength(7)
    expect(sent).toHaveLength(20)
  })
  it("fails closed for old challenges without a masked label", async () => {
    const challenge = await service.sendPhoneChallenge(input, context)
    await store.run("UPDATE login_challenges SET masked_phone = NULL WHERE id = ?", [challenge.challengeId])
    await expect(service.verifyPhoneChallenge({ challengeId: challenge.challengeId, code: sent[0].code }, context)).rejects.toMatchObject({ statusCode: 400 })
    expect(await store.all("SELECT * FROM accounts")).toHaveLength(0)
  })
  it("supports quota changes only through trusted server dependencies", async () => {
    const limited = createPhoneService({ config: () => config, store: () => store, now: () => now, sendSms, verifyTurnstile, limits: { siteDaily: 1 } })
    await limited.sendPhoneChallenge(input, context)
    await expect(limited.sendPhoneChallenge({ ...input, phone: "13900000000" }, { ...context, ip: "198.51.100.2" })).rejects.toMatchObject({ statusCode: 429 })
  })
})

describe("phone HTTP boundaries", () => {
  const request = (handler: EventHandler, body: unknown, cookie?: string, requestOrigin = origin, identity?: string) => toWebHandler(createApp().use(handler))(new Request(`${origin}/api/account/phone`, { method: "POST", headers: { "content-type": "application/json", "origin": requestOrigin, ...(identity ? { "x-account-identity": identity } : {}), ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }))
  it.each(["expired", "revoked"])("allows fresh login with an %s session cookie while requiring a valid matching binding session", async (state) => {
    await store.createAccount("owner")
    await store.createAccount("other")
    const oldToken = "b".repeat(64)
    const ownerToken = "c".repeat(64)
    const otherToken = "d".repeat(64)
    for (const [token, accountId] of [[oldToken, "owner"], [ownerToken, "owner"], [otherToken, "other"]]) {
      await store.run("INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [await sha256(token), accountId, now - 1000, token === oldToken && state === "expired" ? now : now + 60_000])
    }
    if (state === "revoked") await store.run("DELETE FROM account_sessions WHERE token_hash = ?", [await sha256(oldToken)])
    const oldCookie = `${ACCOUNT_SESSION_COOKIE}=${oldToken}`
    const ownerCookie = `${ACCOUNT_SESSION_COOKIE}=${ownerToken}`
    const otherCookie = `${ACCOUNT_SESSION_COOKIE}=${otherToken}`
    const sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
    const deps = { config: () => config, phone: service, sessions }
    const sentLogin = await request(createPhoneSendHandler(deps), input, oldCookie)
    expect(sentLogin.status).toBe(200)
    const browserCookie = sentLogin.headers.get("set-cookie")!.split(";")[0]
    const { challengeId } = await sentLogin.json() as { challengeId: string }
    const verifiedLogin = await request(createPhoneVerifyHandler(deps), { challengeId, code: sent[0].code }, `${oldCookie}; ${browserCookie}`)
    expect(verifiedLogin.status).toBe(200)
    expect(verifiedLogin.headers.get("set-cookie")).toContain(`${ACCOUNT_SESSION_COOKIE}=`)
    expect(verifiedLogin.headers.get("cache-control")).toBe("no-store")

    const bindInput = { ...input, phone: "13900139000", purpose: "bind" }
    expect((await request(createPhoneSendHandler(deps), bindInput, `${oldCookie}; ${browserCookie}`)).status).toBe(401)
    const sentBind = await request(createPhoneSendHandler(deps), bindInput, `${ownerCookie}; ${browserCookie}`, origin, "owner")
    expect(sentBind.status).toBe(200)
    const bindChallenge = await sentBind.json() as { challengeId: string }
    const bindVerification = { challengeId: bindChallenge.challengeId, code: sent[1].code }
    expect((await request(createPhoneVerifyHandler(deps), bindVerification, `${oldCookie}; ${browserCookie}`)).status).toBe(401)
    expect((await request(createPhoneVerifyHandler(deps), bindVerification, `${otherCookie}; ${browserCookie}`, origin, "other")).status).toBe(403)
    expect((await request(createPhoneVerifyHandler(deps), bindVerification, `${ownerCookie}; ${browserCookie}`, origin, "owner")).status).toBe(200)
    const phoneHash = await hmacDigest(config.secret, "phone:+8613900139000")
    expect(await store.get("SELECT account_id FROM account_identities WHERE identifier = ?", [phoneHash])).toEqual({ account_id: "owner" })
  })
  it.each(["database", "config"])("propagates non401 %s errors from optional session lookup on both login endpoints", async (failure) => {
    const sentLogin = await service.sendPhoneChallenge(input, context)
    const sessions = createAccountSessionService({ config: () => failure === "config" ? { ...config, enabled: false } : config, store: () => store, now: () => now })
    if (failure === "database") await db.exec("DROP TABLE account_sessions")
    const deps = { config: () => config, phone: service, sessions }
    const cookie = `${ACCOUNT_SESSION_COOKIE}=${"b".repeat(64)}; __Host-jingman_phone_browser=${context.browserToken}`
    const expectedStatus = failure === "database" ? 500 : 503
    expect((await request(createPhoneSendHandler(deps), { ...input, phone: "13900139000" }, cookie)).status).toBe(expectedStatus)
    expect((await request(createPhoneVerifyHandler(deps), { challengeId: sentLogin.challengeId, code: sent[0].code }, cookie)).status).toBe(expectedStatus)
    expect(sent).toHaveLength(1)
    expect((await store.get("SELECT consumed_at FROM login_challenges WHERE id = ?", [sentLogin.challengeId]))?.consumed_at).toBeNull()
  })
  it.each(["expired", "revoked"])("verifies an actual login challenge despite an %s session cookie", async (state) => {
    await store.createAccount("old-owner")
    const token = "b".repeat(64)
    await store.run("INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [await sha256(token), "old-owner", now - 1000, state === "expired" ? now : now + 60_000])
    if (state === "revoked") await store.run("DELETE FROM account_sessions WHERE token_hash = ?", [await sha256(token)])
    const challenge = await service.sendPhoneChallenge(input, context)
    const sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
    const deps = { config: () => config, phone: service, sessions }
    const cookie = `${ACCOUNT_SESSION_COOKIE}=${token}; __Host-jingman_phone_browser=${context.browserToken}`
    const response = await request(createPhoneVerifyHandler(deps), { challengeId: challenge.challengeId, code: sent[0].code }, cookie)
    expect(response.status).toBe(200)
    expect(response.headers.get("set-cookie")).toContain(`${ACCOUNT_SESSION_COOKIE}=`)
    expect((await store.get("SELECT consumed_at FROM login_challenges WHERE id = ?", [challenge.challengeId]))?.consumed_at).toBe(now)
  })
  it("sets a secure browser cookie, issues session only after OTP and rejects cross-origin/accountId input", async () => {
    const sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
    const handlers = { config: () => config, phone: service, sessions }
    expect((await request(createPhoneSendHandler(handlers), input, undefined, "https://evil.example")).status).toBe(403)
    expect((await request(createPhoneSendHandler(handlers), { ...input, accountId: "forged" })).status).toBe(400)
    const response = await request(createPhoneSendHandler(handlers), input)
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const cookie = response.headers.get("set-cookie")!
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Secure")
    const { challengeId } = await response.json() as { challengeId: string }
    expect((await request(createPhoneVerifyHandler(handlers), { challengeId, code: sent[0].code })).status).toBe(400)
    const verified = await request(createPhoneVerifyHandler(handlers), { challengeId, code: sent[0].code }, cookie.split(";")[0])
    expect(verified.status).toBe(200)
    expect(verified.headers.get("set-cookie")).toContain("__Host-jingman_session=")
    expect(await store.all("SELECT * FROM account_sessions")).toHaveLength(1)
  })
  it("requires a session for binding and returns429 with Retry-After for quota", async () => {
    const sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
    const deps = { config: () => config, phone: service, sessions }
    expect((await request(createPhoneSendHandler(deps), { ...input, purpose: "bind" })).status).toBe(401)
    const first = await request(createPhoneSendHandler(deps), input)
    const browserCookie = first.headers.get("set-cookie")!.split(";")[0]
    const second = await request(createPhoneSendHandler(deps), input, browserCookie)
    expect(second.status).toBe(429)
    expect(second.headers.get("retry-after")).toBe("60")
    expect(second.headers.get("cache-control")).toBe("no-store")
  })
  it("returns static provider failure responses without full phone, OTP or nested credentials", async () => {
    const sessions = createAccountSessionService({ config: () => config, store: () => store, now: () => now })
    const deps = { config: () => config, phone: service, sessions }
    sendSms.mockImplementationOnce(async (phone, code) => {
      sent.push({ phone, code })
      throw Object.assign(new Error(`${phone} ${code} provider-private-key`), { cause: { Authorization: "private-auth-header" } })
    })
    const response = await request(createPhoneSendHandler(deps), input)
    expect(response.status).toBe(502)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const body = await response.text()
    for (const secret of [sent[0].phone, sent[0].code, "provider-private-key", "private-auth-header"]) expect(body).not.toContain(secret)
  })
})
