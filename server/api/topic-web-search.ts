import process from "node:process"
import { createError, defineEventHandler, getHeader, getQuery, readBody, setHeader } from "h3"
import { createWebSearchService, createWebSearchStore, dailySearchLimit } from "../search/web-search"
import { myFetch } from "../utils/fetch"

let service: ReturnType<typeof createWebSearchService> | undefined
export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store")
  const limit = dailySearchLimit(process.env.BOCHA_DAILY_LIMIT)
  const configured = !!process.env.BOCHA_API_KEY && !!process.env.TOPIC_RATE_LIMIT_SECRET && limit > 0
  if (event.method === "GET" && getQuery(event).status === "1" && Object.keys(getQuery(event)).length === 1) return { provider: "bocha", configured, dailyLimit: limit }
  if (event.method !== "POST") throw createError({ statusCode: 405, message: "不支持此请求方式" })
  if (!configured) throw createError({ statusCode: 503, message: "跨站搜索尚未开通，现有站内搜索仍可使用" })
  if (!getHeader(event, "content-type")?.toLowerCase().startsWith("application/json")) throw createError({ statusCode: 415, message: "请求格式不正确" })
  const origin = getHeader(event, "origin")
  if (origin) {
    let allowed = false
    try {
      allowed = new URL(origin).host === getHeader(event, "host")
    } catch {}
    if (!allowed) throw createError({ statusCode: 403, message: "不支持跨站请求" })
  }
  if (!service) {
    const db = useDatabase()
    if (!db) throw createError({ statusCode: 503, message: "跨站搜索暂不可用" })
    service = createWebSearchService({ ...createWebSearchStore(db), key: process.env.BOCHA_API_KEY!, secret: process.env.TOPIC_RATE_LIMIT_SECRET!, dailyLimit: limit, now: Date.now, fetchSearch: body => myFetch<string, "text">("https://api.bocha.cn/v1/web-search", { method: "POST", headers: { Authorization: `Bearer ${process.env.BOCHA_API_KEY}` }, body, responseType: "text", timeout: 10000, retry: 0 }) })
  }
  return service(await readBody(event), getHeader(event, "cf-connecting-ip") || "local")
})
