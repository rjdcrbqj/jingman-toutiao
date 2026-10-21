import process from "node:process"
import { createError, defineEventHandler, getHeader, getQuery, setHeader } from "h3"
import { myFetch } from "../utils/fetch"
import { createSearchService, createSearchStore, validateSearchRequest } from "../search/service"
import { createRSSHubSearch } from "../search/rsshub"

let service: ReturnType<typeof createSearchService> | undefined
export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store")
  if (event.method !== "GET") throw createError({ statusCode: 405, message: "不支持此请求方式" })
  const input = validateSearchRequest(getQuery(event))
  if (!process.env.TOPIC_RATE_LIMIT_SECRET) throw createError({ statusCode: 503, message: "主动搜索暂未配置" })
  if (!service) {
    const db = useDatabase()
    if (!db) throw createError({ statusCode: 503, message: "搜索服务暂不可用" })
    service = createSearchService({ ...createSearchStore(db), secret: process.env.TOPIC_RATE_LIMIT_SECRET, now: Date.now, fetchPage: (url, options) => myFetch<string, "text">(url, { ...options, responseType: "text", timeout: 8000, retry: 0 }), fetchRSSHub: process.env.RSSHUB_ACCESS_KEY ? createRSSHubSearch({ key: process.env.RSSHUB_ACCESS_KEY, now: Date.now, fetchText: url => myFetch<string, "text">(url, { responseType: "text", timeout: 25000, retry: 0 }) }) : undefined })
  }
  return service(input, getHeader(event, "cf-connecting-ip") || "local")
})
