import { createError } from "h3"
import { getAccountConfig } from "../config"

export type PhoneAction = "phone_login" | "phone_bind"
interface Dependencies {
  config: () => { secretKey: string, hostname: string } | undefined
  fetch?: typeof fetch
}

export function createTurnstile(deps: Dependencies) {
  return async (token: string, ip: string, action: PhoneAction = "phone_login"): Promise<void> => {
    const config = deps.config()
    if (!config?.secretKey || !config.hostname) throw createError({ statusCode: 503, message: "网站验证尚未配置" })
    if (typeof token !== "string" || !token.trim() || token.length > 2048) throw createError({ statusCode: 400, message: "请重新完成网站验证" })
    try {
      const response = await (deps.fetch ?? fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: config.secretKey, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(10_000),
      })
      const data = await response.json() as { success?: boolean, hostname?: string, action?: string }
      if (!response.ok || data.success !== true || data.hostname !== config.hostname || data.action !== action) throw new Error("failed")
    } catch {
      throw createError({ statusCode: 400, message: "网站验证失败，请重新验证" })
    }
  }
}

export const verifyTurnstile = createTurnstile({ config: () => {
  const config = getAccountConfig()
  return config.turnstile ? { secretKey: config.turnstile.secretKey, hostname: new URL(config.baseURL).hostname } : undefined
} })
