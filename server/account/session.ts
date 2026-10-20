import type { H3Event } from "h3"
import { createError, deleteCookie, getCookie, getHeader, setCookie } from "h3"
import type { AccountConfig } from "./config"
import { getAccountConfig } from "./config"
import { AccountStore } from "./store"
import { accountNoStore, assertSameOrigin, randomToken, sha256 } from "./security"

export const ACCOUNT_SESSION_COOKIE = "__Host-jingman_session"
export const ACCOUNT_SESSION_MAX_AGE = 30 * 24 * 60 * 60
const cookieOptions = { secure: true, httpOnly: true, sameSite: "lax" as const, path: "/" }

export interface AccountSessionResponse {
  account: { id: string, createdAt: number }
  identities: { provider: "phone" | "wechat", label: string }[]
}

export interface AccountSessionDependencies {
  config: () => AccountConfig
  store: () => AccountStore | Promise<AccountStore>
  now?: () => number
}

function sessionToken(event: H3Event): string | undefined {
  const token = getCookie(event, ACCOUNT_SESSION_COOKIE)
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined
}

/** 依赖只由可信服务端调用方提供，不读取请求体、头部或 context 中的账号ID。 */
export function createAccountSessionService(deps: AccountSessionDependencies) {
  const now = deps.now ?? Date.now
  function config(event: H3Event) {
    accountNoStore(event)
    const value = deps.config()
    if (!value.enabled) throw createError({ statusCode: 503, message: "账号服务尚未配置" })
    return value
  }

  async function requireAccount(event: H3Event, assertIdentity = false): Promise<{ id: string }> {
    config(event)
    const token = sessionToken(event)
    if (!token) throw createError({ statusCode: 401, message: "请先登录" })
    const store = await deps.store()
    const account = await store.get<{ id: string }>("SELECT a.id FROM account_sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?", [await sha256(token), now()])
    if (!account) throw createError({ statusCode: 401, message: "登录已失效" })
    // The header is a precondition only. Cookie authentication above selects the account.
    if (assertIdentity && getHeader(event, "x-account-identity") !== account.id)
      throw createError({ statusCode: 412, message: "账号已变化，请重新确认登录状态" })
    return account
  }

  async function createAccountSession(event: H3Event, accountId: string): Promise<void> {
    config(event)
    const store = await deps.store()
    const token = randomToken()
    const oldToken = sessionToken(event)
    const createdAt = now()
    await store.batch([
      ...(oldToken ? [{ sql: "DELETE FROM account_sessions WHERE token_hash = ?", params: [await sha256(oldToken)] }] : []),
      { sql: "INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)", params: [await sha256(token), accountId, createdAt, createdAt + ACCOUNT_SESSION_MAX_AGE * 1000] },
      { sql: "DELETE FROM account_sessions WHERE token_hash IN (SELECT token_hash FROM account_sessions WHERE expires_at <= ? LIMIT 100)", params: [createdAt] },
    ])
    setCookie(event, ACCOUNT_SESSION_COOKIE, token, { ...cookieOptions, maxAge: ACCOUNT_SESSION_MAX_AGE, expires: new Date(createdAt + ACCOUNT_SESSION_MAX_AGE * 1000) })
  }

  async function revokeAccountSession(event: H3Event): Promise<void> {
    assertSameOrigin(event, config(event))
    try {
      await requireAccount(event, true)
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode !== 401) throw error
    }
    const token = sessionToken(event)
    if (token) await (await deps.store()).run("DELETE FROM account_sessions WHERE token_hash = ?", [await sha256(token)])
    deleteCookie(event, ACCOUNT_SESSION_COOKIE, cookieOptions)
  }

  async function getSession(event: H3Event): Promise<AccountSessionResponse> {
    const { id } = await requireAccount(event)
    const store = await deps.store()
    const account = await store.getAccount(id)
    if (!account) throw createError({ statusCode: 401, message: "登录已失效" })
    const identities = await store.all<{ provider: "phone" | "wechat", masked_phone: string | null }>("SELECT provider, masked_phone FROM account_identities WHERE account_id = ? ORDER BY created_at, id", [id])
    return {
      account: { id, createdAt: account.created_at },
      identities: identities.map(identity => ({ provider: identity.provider, label: identity.provider === "phone" ? identity.masked_phone ?? "手机号" : "微信" })),
    }
  }

  return { requireAccount, createAccountSession, revokeAccountSession, getSession }
}

export type AccountSessionService = ReturnType<typeof createAccountSessionService>

export const accountSessionService = createAccountSessionService({
  config: getAccountConfig,
  store: () => {
    const db = useDatabase()
    if (!db) throw createError({ statusCode: 503, message: "账号数据库不可用" })
    return new AccountStore(db)
  },
})

export const requireAccount = accountSessionService.requireAccount
export const createAccountSession = accountSessionService.createAccountSession
export const revokeAccountSession = accountSessionService.revokeAccountSession
