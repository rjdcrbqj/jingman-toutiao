import { createError } from "h3"
import type { AccountConfig } from "../config"
import { getAccountConfig } from "../config"

export interface WechatIdentity {
  openId: string
  unionId?: string
}
interface Dependencies {
  config: () => AccountConfig
  fetch?: typeof fetch
}

export function createWechatCodeExchange(deps: Dependencies) {
  return async (code: string): Promise<WechatIdentity> => {
    const config = deps.config()
    if (!config.enabled || !config.wechat) throw createError({ statusCode: 503, message: "微信登录尚未配置" })
    if (typeof code !== "string" || !code.trim() || code.length > 512) throw createError({ statusCode: 400, message: "微信授权已失效，请重新登录" })
    try {
      const url = new URL("https://api.weixin.qq.com/sns/oauth2/access_token")
      url.search = new URLSearchParams({ appid: config.wechat.appId, secret: config.wechat.appSecret, code, grant_type: "authorization_code" }).toString()
      const response = await (deps.fetch ?? fetch)(url.toString(), { signal: AbortSignal.timeout(10_000), redirect: "error" })
      const data = await response.json() as { errcode?: number, openid?: unknown, unionid?: unknown, access_token?: unknown }
      if (!response.ok || !data || data.errcode || typeof data.openid !== "string" || !data.openid.trim() || data.openid.length > 256 || typeof data.access_token !== "string" || !data.access_token || (data.unionid !== undefined && (typeof data.unionid !== "string" || !data.unionid.trim() || data.unionid.length > 256))) throw new Error("invalid response")
      return { openId: data.openid, ...(typeof data.unionid === "string" ? { unionId: data.unionid } : {}) }
    } catch {
      // GET 地址含 AppSecret；绝不保留外部异常的 message、request 或 cause。
      throw createError({ statusCode: 502, message: "微信授权失败，请重新登录" })
    }
  }
}

export const exchangeWechatCode = createWechatCodeExchange({ config: getAccountConfig })
