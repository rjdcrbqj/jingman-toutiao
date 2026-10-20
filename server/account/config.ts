import process from "node:process"

export interface SMSConfig {
  secretId: string
  secretKey: string
  sdkAppId: string
  signName: string
  templateId: string
  region: string
}

export interface AccountConfig {
  enabled: boolean
  baseURL: string
  secret: string
  sms?: SMSConfig
  wechat?: { appId: string, appSecret: string }
  turnstile?: { siteKey: string, secretKey: string }
}

export interface PublicAccountConfig {
  enabled: boolean
  methods: { phone: boolean, wechat: boolean }
  turnstileSiteKey?: string
}

export type AccountEnvironment = Record<string, string | undefined>

/** 只读取服务端环境；返回对象不得直接作为接口响应。 */
export function getAccountConfig(env: AccountEnvironment = process.env): AccountConfig {
  const value = (name: string) => env[name]?.trim() ?? ""
  let baseURL = ""
  try {
    const url = new URL(value("AUTH_BASE_URL"))
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    if ((url.protocol === "https:" || (local && url.protocol === "http:")) && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash)
      baseURL = url.origin
  } catch {}
  const secret = value("AUTH_SECRET")
  const smsValues = ["SMS_SECRET_ID", "SMS_SECRET_KEY", "SMS_SDK_APP_ID", "SMS_SIGN_NAME", "SMS_TEMPLATE_ID"].map(value)
  return {
    enabled: value("ACCOUNT_ENABLED") === "true" && !!baseURL && new TextEncoder().encode(secret).byteLength >= 32,
    baseURL,
    secret,
    sms: smsValues.every(Boolean)
      ? { secretId: smsValues[0], secretKey: smsValues[1], sdkAppId: smsValues[2], signName: smsValues[3], templateId: smsValues[4], region: value("SMS_REGION") || "ap-guangzhou" }
      : undefined,
    wechat: value("WECHAT_APP_ID") && value("WECHAT_APP_SECRET") ? { appId: value("WECHAT_APP_ID"), appSecret: value("WECHAT_APP_SECRET") } : undefined,
    turnstile: value("TURNSTILE_SITE_KEY") && value("TURNSTILE_SECRET_KEY") ? { siteKey: value("TURNSTILE_SITE_KEY"), secretKey: value("TURNSTILE_SECRET_KEY") } : undefined,
  }
}

/** 明确列出公开字段，禁止展开服务器配置。 */
export function publicAccountConfig(config: AccountConfig = getAccountConfig()): PublicAccountConfig {
  const phone = config.enabled && !!config.sms && !!config.turnstile
  return {
    enabled: config.enabled,
    methods: { phone, wechat: config.enabled && !!config.wechat },
    ...(phone ? { turnstileSiteKey: config.turnstile!.siteKey } : {}),
  }
}
