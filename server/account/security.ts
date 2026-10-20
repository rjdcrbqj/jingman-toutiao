import type { H3Event } from "h3"
import { createError, getHeader, setHeader } from "h3"
import type { AccountConfig } from "./config"
import { getAccountConfig } from "./config"

export function accountNoStore(event: H3Event): void {
  setHeader(event, "Cache-Control", "no-store")
}

export function assertSameOrigin(event: H3Event, config: AccountConfig = getAccountConfig()): void {
  accountNoStore(event)
  if (!config.enabled) throw createError({ statusCode: 503, message: "账号服务尚未配置" })
  if (getHeader(event, "origin") !== config.baseURL || getHeader(event, "sec-fetch-site") === "cross-site")
    throw createError({ statusCode: 403, message: "请求来源无效" })
}

function hex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")
}

export function randomToken(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)))
}

export async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))
}

/** 调用方应在 value 中加用途前缀，隔离手机号、验证码和浏览器摘要。 */
export async function hmacDigest(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)))
}
