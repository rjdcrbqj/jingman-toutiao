import type { H3Event } from "h3"
import { createError, getCookie, getHeader, getRequestIP, setCookie } from "h3"
import type { Primitive } from "db0"
import type { AccountConfig } from "./config"
import { getAccountConfig } from "./config"
import { AccountStore } from "./store"
import { hmacDigest, randomToken } from "./security"
import { sendSms } from "./providers/tencent-sms"
import { verifyTurnstile } from "./providers/turnstile"
import type { PhoneAction } from "./providers/turnstile"
import { ACCOUNT_SESSION_COOKIE, accountSessionService } from "./session"
import type { AccountSessionService } from "./session"

/** 仅由可信服务端构造；accountId 必须通过 requireAccount 验证。 */
export interface PhoneContext {
  browserToken: string
  ip: string
  accountId?: string
}
export interface PhoneInput {
  phone: string
  turnstileToken: string
  purpose: "login" | "bind"
}
export interface PhoneVerification {
  challengeId: string
  code: string
}
interface Dependencies {
  config: () => AccountConfig
  store: () => AccountStore | Promise<AccountStore>
  now?: () => number
  sendSms?: (phone: string, code: string) => Promise<void>
  verifyTurnstile?: (token: string, ip: string, action: PhoneAction) => Promise<void>
  limits?: Partial<PhoneLimits>
}
export interface PhoneLimits {
  phoneHourly: number
  phoneDaily: number
  ipHourly: number
  ipDaily: number
  siteDaily: number
}
interface Challenge {
  phone_hash: string
  masked_phone: string | null
  purpose: "login" | "bind"
  account_id: string | null
}

export function normalizePhone(value: string): string {
  if (typeof value !== "string" || value.length > 32) throw createError({ statusCode: 400, message: "暂仅支持中国大陆+86手机号" })
  const phone = value.replace(/[ -]/g, "")
  if (/^1[3-9]\d{9}$/.test(phone)) return `+86${phone}`
  if (/^\+861[3-9]\d{9}$/.test(phone)) return phone
  throw createError({ statusCode: 400, message: "暂仅支持中国大陆+86手机号" })
}

function otp(): string {
  // 拒绝采样，避免取模偏差；绝不使用 Math.random 或固定测试码。
  const bytes = new Uint32Array(1)
  do {
    crypto.getRandomValues(bytes)
  } while (bytes[0] >= 4_294_000_000)
  return String(bytes[0] % 1_000_000).padStart(6, "0")
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw createError({ statusCode: 400, message: "请求参数无效" })
  return value as Record<string, unknown>
}

export function createPhoneService(deps: Dependencies) {
  const clock = deps.now ?? Date.now
  const quotas: PhoneLimits = { phoneHourly: 5, phoneDaily: 10, ipHourly: 20, ipDaily: 100, siteDaily: 500, ...deps.limits }
  if (Object.values(quotas).some(value => !Number.isSafeInteger(value) || value < 1)) throw new Error("短信限额配置无效")
  function config() {
    const config = deps.config()
    if (!config.enabled || !config.sms || !config.turnstile) throw createError({ statusCode: 503, message: "手机号登录尚未配置" })
    return config
  }
  function browser(context: PhoneContext) {
    if (!/^[a-f0-9]{64}$/.test(context.browserToken) || !context.ip) throw createError({ statusCode: 400, message: "请重新获取验证码" })
  }

  async function sendPhoneChallenge(value: PhoneInput, context: PhoneContext): Promise<{ challengeId: string, retryAfter: number }> {
    const cfg = config()
    const input = object(value, ["phone", "turnstileToken", "purpose"])
    const phone = normalizePhone(input.phone as string)
    if (input.purpose !== "login" && input.purpose !== "bind") throw createError({ statusCode: 400, message: "验证用途无效" })
    if (typeof input.turnstileToken !== "string" || !input.turnstileToken.trim() || input.turnstileToken.length > 2048) throw createError({ statusCode: 400, message: "请重新完成网站验证" })
    browser(context)
    if (input.purpose === "bind" && !context.accountId) throw createError({ statusCode: 401, message: "请先登录" })
    const store = await deps.store()
    if (input.purpose === "bind" && !await store.getAccount(context.accountId!)) throw createError({ statusCode: 401, message: "请先登录" })
    try {
      await (deps.verifyTurnstile ?? verifyTurnstile)(input.turnstileToken, context.ip, `phone_${input.purpose}`)
    } catch {
      throw createError({ statusCode: 400, message: "网站验证失败，请重新验证" })
    }
    const now = clock()
    const id = randomToken()
    const code = otp()
    const phoneHash = await hmacDigest(cfg.secret, `phone:${phone}`)
    const ipHash = await hmacDigest(cfg.secret, `phone-ip:${context.ip}`)
    const browserHash = await hmacDigest(cfg.secret, `phone-browser:${context.browserToken}`)
    const codeHash = await hmacDigest(cfg.secret, `phone-otp:${id}:${code}`)
    const hourEnd = (Math.floor(now / 3_600_000) + 1) * 3_600_000
    // Asia/Shanghai (UTC+8) 自然日；小时按 UTC 整点，亦为上海整点。
    const dayEnd = (Math.floor((now + 28_800_000) / 86_400_000) + 1) * 86_400_000 - 28_800_000
    const limits = [
      { key: `phone:cooldown:${phoneHash}`, max: 1, end: now + 60_000 },
      { key: `phone:hour:${phoneHash}`, max: quotas.phoneHourly, end: hourEnd },
      { key: `phone:day:${phoneHash}`, max: quotas.phoneDaily, end: dayEnd },
      { key: `phone:ip-hour:${ipHash}`, max: quotas.ipHourly, end: hourEnd },
      { key: `phone:ip-day:${ipHash}`, max: quotas.ipDaily, end: dayEnd },
      { key: "phone:site-day", max: quotas.siteDaily, end: dayEnd },
    ]
    const blocked = limits.map(() => "EXISTS (SELECT 1 FROM auth_rate_limits WHERE key = ? AND expires_at > ? AND count >= ?)").join(" OR ")
    const limitParams = limits.flatMap(limit => [limit.key, now, limit.max])
    const results = await store.batch([
      { sql: `INSERT INTO login_challenges (id, phone_hash, code_hash, purpose, account_id, browser_hash, expires_at, attempts_left, created_at, masked_phone)
          SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?, ? WHERE NOT (${blocked})`, params: [id, phoneHash, codeHash, input.purpose, input.purpose === "bind" ? context.accountId! : null, browserHash, now + 300_000, now, `${phone.slice(3, 6)}****${phone.slice(-4)}`, ...limitParams] },
      ...limits.map(limit => ({ sql: `INSERT INTO auth_rate_limits (key, count, expires_at) SELECT ?, 1, ? WHERE EXISTS (SELECT 1 FROM login_challenges WHERE id = ?)
          ON CONFLICT(key) DO UPDATE SET count = CASE WHEN auth_rate_limits.expires_at <= ? THEN 1 ELSE auth_rate_limits.count + 1 END, expires_at = CASE WHEN auth_rate_limits.expires_at <= ? THEN excluded.expires_at ELSE auth_rate_limits.expires_at END`, params: [limit.key, limit.end, id, now, now] })),
      { sql: "DELETE FROM auth_rate_limits WHERE key IN (SELECT key FROM auth_rate_limits WHERE expires_at <= ? LIMIT 100)", params: [now] },
      { sql: "DELETE FROM login_challenges WHERE id IN (SELECT id FROM login_challenges WHERE expires_at <= ? LIMIT 100)", params: [now] },
    ])
    if (!results[0].changes) throw createError({ statusCode: 429, message: "验证码发送频繁，请稍后再试" })
    try {
      await (deps.sendSms ?? sendSms)(phone, code)
    } catch {
      await store.run("UPDATE login_challenges SET consumed_at = ?, attempts_left = 0 WHERE id = ?", [clock(), id])
      throw createError({ statusCode: 502, message: "短信发送失败，请稍后重试" })
    }
    await store.run("UPDATE login_challenges SET attempts_left = 5 WHERE id = ? AND consumed_at IS NULL", [id])
    return { challengeId: id, retryAfter: 60 }
  }

  async function verifyPhoneChallenge(value: PhoneVerification, context: PhoneContext): Promise<{ accountId: string }> {
    const cfg = config()
    const input = object(value, ["challengeId", "code"])
    if (typeof input.challengeId !== "string" || !/^[a-f0-9]{64}$/.test(input.challengeId) || typeof input.code !== "string" || !/^\d{6}$/.test(input.code)) throw createError({ statusCode: 400, message: "验证码无效或已过期" })
    browser(context)
    const store = await deps.store()
    const challenge = await store.get<Challenge>("SELECT phone_hash, masked_phone, purpose, account_id FROM login_challenges WHERE id = ?", [input.challengeId])
    if (!challenge?.masked_phone || !/^1[3-9]\d\*{4}\d{4}$/.test(challenge.masked_phone)) throw createError({ statusCode: 400, message: "请重新获取验证码" })
    if (challenge.purpose === "bind") {
      if (!context.accountId) throw createError({ statusCode: 401, message: "请先登录" })
      if (context.accountId !== challenge.account_id) throw createError({ statusCode: 403, message: "验证账号不符" })
    }
    const now = clock()
    const marker = `used:${randomToken()}`
    const codeHash = await hmacDigest(cfg.secret, `phone-otp:${input.challengeId}:${input.code}`)
    const browserHash = await hmacDigest(cfg.secret, `phone-browser:${context.browserToken}`)
    const accountId = challenge.purpose === "bind" ? challenge.account_id! : randomToken()
    const guard = "EXISTS (SELECT 1 FROM login_challenges WHERE id = ? AND code_hash = ?)"
    const guardParams: Primitive[] = [input.challengeId, marker]
    const results = await store.batch([
      { sql: `UPDATE login_challenges SET attempts_left = attempts_left - 1, consumed_at = CASE WHEN code_hash = ? THEN ? ELSE NULL END, code_hash = CASE WHEN code_hash = ? THEN ? ELSE code_hash END
          WHERE id = ? AND browser_hash = ? AND purpose = ? AND account_id IS ? AND consumed_at IS NULL AND expires_at > ? AND attempts_left > 0 RETURNING code_hash`, params: [codeHash, now, codeHash, marker, input.challengeId, browserHash, challenge.purpose, challenge.account_id, now] },
      { sql: `INSERT INTO accounts (id, created_at) SELECT ?, ? WHERE ? = 'login' AND ${guard} AND NOT EXISTS (SELECT 1 FROM account_identities WHERE provider = 'phone' AND identifier = ?)`, params: [accountId, now, challenge.purpose, ...guardParams, challenge.phone_hash] },
      { sql: `INSERT INTO account_preferences (account_id, updated_at) SELECT id, ? FROM accounts WHERE id = ? AND ? = 'login' AND ${guard} ON CONFLICT(account_id) DO NOTHING`, params: [now, accountId, challenge.purpose, ...guardParams] },
      { sql: `INSERT INTO account_identities (id, account_id, provider, identifier, masked_phone, created_at) SELECT ?, ?, 'phone', ?, ?, ? WHERE ${guard} ON CONFLICT(provider, identifier) DO NOTHING`, params: [randomToken(), accountId, challenge.phone_hash, challenge.masked_phone, now, ...guardParams] },
      { sql: `SELECT account_id FROM account_identities WHERE provider = 'phone' AND identifier = ? AND ${guard}`, params: [challenge.phone_hash, ...guardParams] },
    ])
    if (results[0].rows[0]?.code_hash !== marker) throw createError({ statusCode: 400, message: "验证码无效或已过期" })
    const identity = results[4].rows[0]
    if (!identity || (challenge.purpose === "bind" && identity.account_id !== challenge.account_id)) throw createError({ statusCode: 409, message: "该手机号已属于其他账号，无法绑定" })
    return { accountId: identity.account_id as string }
  }
  return { sendPhoneChallenge, verifyPhoneChallenge }
}

export type PhoneService = ReturnType<typeof createPhoneService>
export const phoneService = createPhoneService({ config: getAccountConfig, store: () => {
  const db = useDatabase()
  if (!db) throw createError({ statusCode: 503, message: "账号数据库不可用" })
  return new AccountStore(db)
} })
export const sendPhoneChallenge = phoneService.sendPhoneChallenge
export const verifyPhoneChallenge = phoneService.verifyPhoneChallenge

export interface PhoneHandlerDependencies {
  config: () => AccountConfig
  phone: PhoneService
  sessions: AccountSessionService
}
export const phoneHandlerDependencies: PhoneHandlerDependencies = { config: getAccountConfig, phone: phoneService, sessions: accountSessionService }
export const PHONE_BROWSER_COOKIE = "__Host-jingman_phone_browser"

export async function phoneRequestContext(event: H3Event, sessions: AccountSessionService, createBrowser = false, binding = false): Promise<PhoneContext> {
  // Pages 注入的 CF-Connecting-IP 为生产地址；不信任可自报的 X-Forwarded-For。
  const ip = getHeader(event, "cf-connecting-ip") || getRequestIP(event) || "unknown"
  let accountId: string | undefined
  if (binding || getCookie(event, ACCOUNT_SESSION_COOKIE)) {
    try {
      accountId = (await sessions.requireAccount(event, true)).id
    } catch (error) {
      // 旧会话失效时允许重新登录；绑定仍由有效会话及挑战内的原账号约束。
      if (binding || (error as { statusCode?: number }).statusCode !== 401) throw error
    }
  }
  let browserToken = getCookie(event, PHONE_BROWSER_COOKIE)
  if (createBrowser) {
    if (!browserToken || !/^[a-f0-9]{64}$/.test(browserToken)) browserToken = randomToken()
    // Extend the browser binding across every fresh challenge without breaking older ones.
    setCookie(event, PHONE_BROWSER_COOKIE, browserToken, { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: 1800 })
  }
  return { browserToken: browserToken ?? "", ip, accountId }
}
