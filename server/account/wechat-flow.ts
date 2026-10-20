import type { H3Event } from "h3"
import { createError, getCookie, setCookie } from "h3"
import type { AccountConfig } from "./config"
import { getAccountConfig } from "./config"
import { AccountStore } from "./store"
import type { AccountSessionService } from "./session"
import { accountSessionService } from "./session"
import type { WechatIdentity } from "./providers/wechat"
import { exchangeWechatCode } from "./providers/wechat"
import { accountNoStore, assertSameOrigin, hmacDigest, randomToken } from "./security"

export const WECHAT_BROWSER_COOKIE = "__Host-jingman_wechat_browser"
interface Dependencies {
  config: () => AccountConfig
  store: () => AccountStore | Promise<AccountStore>
  sessions: AccountSessionService
  exchange?: (code: string) => Promise<WechatIdentity>
  now?: () => number
}
interface StateRow {
  purpose: "login" | "bind"
  account_id: string | null
}

export function createWechatFlow(deps: Dependencies) {
  const clock = deps.now ?? Date.now
  const resultURL = (status: "success" | "error" | "conflict") => `${deps.config().baseURL}/?account=wechat-${status}`
  function configured(event: H3Event) {
    accountNoStore(event)
    const config = deps.config()
    if (!config.enabled || !config.wechat) throw createError({ statusCode: 503, message: "微信登录尚未配置" })
    return { ...config, wechat: config.wechat }
  }

  async function startWechat(event: H3Event, purpose: "login" | "bind"): Promise<string> {
    const config = configured(event)
    assertSameOrigin(event, config)
    if (purpose !== "login" && purpose !== "bind") throw createError({ statusCode: 400, message: "验证用途无效" })
    const accountId = purpose === "bind" ? (await deps.sessions.requireAccount(event, true)).id : null
    const previousBrowser = getCookie(event, WECHAT_BROWSER_COOKIE)
    const browser = previousBrowser && /^[a-f0-9]{64}$/.test(previousBrowser) ? previousBrowser : randomToken()
    const state = randomToken()
    const now = clock()
    const store = await deps.store()
    await store.batch([
      { sql: "DELETE FROM wechat_states WHERE state_hash IN (SELECT state_hash FROM wechat_states WHERE expires_at <= ? LIMIT 100)", params: [now] },
      { sql: "INSERT INTO wechat_states (state_hash, browser_hash, purpose, account_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)", params: [await hmacDigest(config.secret, `wechat-state:${config.wechat.appId}:${state}`), await hmacDigest(config.secret, `wechat-browser:${browser}`), purpose, accountId, now + 600_000, now] },
    ])
    setCookie(event, WECHAT_BROWSER_COOKIE, browser, { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 })
    const url = new URL("https://open.weixin.qq.com/connect/qrconnect")
    url.search = new URLSearchParams({ appid: config.wechat.appId, redirect_uri: `${config.baseURL}/api/account/wechat/callback`, response_type: "code", scope: "snsapi_login", state }).toString()
    url.hash = "wechat_redirect"
    return url.toString()
  }

  async function finishWechat(event: H3Event, code: string, state: string): Promise<string> {
    accountNoStore(event)
    try {
      const config = configured(event)
      const browser = getCookie(event, WECHAT_BROWSER_COOKIE)
      if (!/^[a-f0-9]{64}$/.test(state) || !browser || !/^[a-f0-9]{64}$/.test(browser)) return resultURL("error")
      const store = await deps.store()
      // UPDATE RETURNING 将浏览器校验、有效期检查和一次消费合并，只有获胜请求能交换 code。
      const verified = await store.get<StateRow>("UPDATE wechat_states SET consumed_at = ? WHERE state_hash = ? AND browser_hash = ? AND consumed_at IS NULL AND expires_at > ? RETURNING purpose, account_id", [clock(), await hmacDigest(config.secret, `wechat-state:${config.wechat.appId}:${state}`), await hmacDigest(config.secret, `wechat-browser:${browser}`), clock()])
      if (!verified || typeof code !== "string" || !code.trim() || code.length > 512) return resultURL("error")
      if (verified.purpose === "bind" && (await deps.sessions.requireAccount(event)).id !== verified.account_id) return resultURL("error")
      const identity = await (deps.exchange ?? exchangeWechatCode)(code)
      if (!identity || typeof identity.openId !== "string" || !identity.openId.trim() || identity.openId.length > 256 || (identity.unionId !== undefined && (typeof identity.unionId !== "string" || !identity.unionId.trim() || identity.unionId.length > 256))) return resultURL("error")
      if (verified.purpose === "bind" && (await deps.sessions.requireAccount(event)).id !== verified.account_id) return resultURL("error")
      const now = clock()
      const accountId = verified.purpose === "bind" ? verified.account_id! : randomToken()
      // 无歧义的 AppID/OpenID 元组；UnionID 仅存储，绝不作为账号合并依据。
      const identifier = JSON.stringify([config.wechat.appId, identity.openId])
      const results = await store.batch([
        { sql: "INSERT INTO accounts (id, created_at) SELECT ?, ? WHERE ? = 'login' AND NOT EXISTS (SELECT 1 FROM account_identities WHERE provider = 'wechat' AND identifier = ?)", params: [accountId, now, verified.purpose, identifier] },
        { sql: "INSERT INTO account_preferences (account_id, updated_at) SELECT id, ? FROM accounts WHERE id = ? AND ? = 'login' ON CONFLICT(account_id) DO NOTHING", params: [now, accountId, verified.purpose] },
        { sql: "INSERT INTO account_identities (id, account_id, provider, identifier, union_id, created_at) SELECT ?, id, 'wechat', ?, ?, ? FROM accounts WHERE id = ? ON CONFLICT(provider, identifier) DO NOTHING", params: [randomToken(), identifier, identity.unionId ?? null, now, accountId] },
        { sql: "SELECT account_id FROM account_identities WHERE provider = 'wechat' AND identifier = ?", params: [identifier] },
      ])
      const owner = results[3].rows[0]?.account_id
      if (!owner) return resultURL("error")
      if (verified.purpose === "bind" && owner !== verified.account_id) return resultURL("conflict")
      if (verified.purpose === "login") await deps.sessions.createAccountSession(event, owner as string)
      return resultURL("success")
    } catch {
      // 回调错误只传固定状态；不把 code、OpenID、提供方错误或会话放进跳转地址。
      return resultURL("error")
    }
  }
  return { startWechat, finishWechat, errorURL: () => resultURL("error") }
}
export type WechatFlow = ReturnType<typeof createWechatFlow>
export const wechatFlow = createWechatFlow({ config: getAccountConfig, store: () => {
  const db = useDatabase()
  if (!db) throw createError({ statusCode: 503, message: "账号数据库不可用" })
  return new AccountStore(db)
}, sessions: accountSessionService })
export const startWechat = wechatFlow.startWechat
export const finishWechat = wechatFlow.finishWechat
