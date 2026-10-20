import { createError } from "h3"
import type { SMSConfig } from "../config"
import { getAccountConfig } from "../config"
import { sha256 } from "../security"

interface Dependencies {
  config: () => SMSConfig | undefined
  fetch?: typeof fetch
  now?: () => number
}

async function hmac(key: string | Uint8Array, value: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey("raw", typeof key === "string" ? new TextEncoder().encode(key) : key as Uint8Array<ArrayBuffer>, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, new TextEncoder().encode(value)))
}

/** 一次调用只尝试一次发送，失败不自动重试，避免重复计费。 */
export function createTencentSms(deps: Dependencies) {
  return async (phone: string, code: string): Promise<void> => {
    const config = deps.config()
    if (!config || !Object.values(config).every(Boolean)) throw createError({ statusCode: 503, message: "短信服务尚未配置" })
    if (!/^\+861[3-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(code)) throw createError({ statusCode: 400, message: "短信参数无效" })
    try {
      const body = JSON.stringify({ PhoneNumberSet: [phone], SmsSdkAppId: config.sdkAppId, SignName: config.signName, TemplateId: config.templateId, TemplateParamSet: [code] })
      const timestamp = Math.floor((deps.now ?? Date.now)() / 1000)
      const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
      const scope = `${date}/sms/tc3_request`
      const canonical = `POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:sms.tencentcloudapi.com\n\ncontent-type;host\n${await sha256(body)}`
      const dateKey = await hmac(`TC3${config.secretKey}`, date)
      const serviceKey = await hmac(dateKey, "sms")
      const signingKey = await hmac(serviceKey, "tc3_request")
      const signature = Array.from(await hmac(signingKey, `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${await sha256(canonical)}`), b => b.toString(16).padStart(2, "0")).join("")
      const response = await (deps.fetch ?? fetch)("https://sms.tencentcloudapi.com/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Host": "sms.tencentcloudapi.com",
          "X-TC-Action": "SendSms",
          "X-TC-Version": "2021-01-11",
          "X-TC-Timestamp": String(timestamp),
          "X-TC-Region": config.region,
          "Authorization": `TC3-HMAC-SHA256 Credential=${config.secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      })
      const data = await response.json() as { Response?: { SendStatusSet?: { Code?: string }[] } }
      if (!response.ok || data.Response?.SendStatusSet?.length !== 1 || data.Response.SendStatusSet[0].Code !== "Ok") throw new Error("failed")
    } catch {
      throw createError({ statusCode: 502, message: "短信发送失败，请稍后重试" })
    }
  }
}

export const sendSms = createTencentSms({ config: () => getAccountConfig().sms })
