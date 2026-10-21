import type { Database } from "db0"
import type { SearchReply, SearchRequest } from "@shared/topic-search"
import { createError } from "h3"
import { hmacDigest, sha256 } from "../account/security"
import { parseBaiduSearch } from "./adapters"

export function validateSearchRequest(value: unknown): SearchRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw createError({ statusCode: 400, message: "搜索参数不正确" })
  const r = value as Record<string, unknown>
  if (Object.keys(r).some(k => !["platform", "q", "period", "sort"].includes(k)) || r.platform !== "baidu" || typeof r.q !== "string" || !r.q.trim() || r.q.trim().length > 40 || [...r.q].some(c => c.charCodeAt(0) < 32)
    || !["24h", "7d", "30d", "all"].includes(r.period as string) || !["relevance", "latest"].includes(r.sort as string)) {
    throw createError({ statusCode: 400, message: "搜索参数不正确" })
  }
  return { platform: "baidu", q: r.q.trim(), period: r.period as SearchRequest["period"], sort: r.sort as SearchRequest["sort"] }
}
export async function searchCacheKey(request: SearchRequest): Promise<string> {
  return `topic-search:${await sha256(JSON.stringify([request.platform, request.q.toLowerCase(), request.period, request.sort]))}`
}
export function createSearchStore(db: Database) {
  return {
    getCache: async (key: string): Promise<SearchReply | undefined> => {
      const row = await db.prepare("SELECT data, updated FROM cache WHERE id = ?").get(key) as { data: string, updated: number } | undefined
      if (row) return { id: "baidu", status: "success", items: JSON.parse(row.data), updatedTime: row.updated }
    },
    setCache: async (key: string, reply: SearchReply) => {
      await db.prepare("INSERT OR REPLACE INTO cache (id, data, updated) VALUES (?, ?, ?)").run(key, JSON.stringify(reply.items), reply.updatedTime)
    },
    takeQuota: async (key: string, now: number): Promise<boolean> => {
      const row = await db.prepare(`INSERT INTO topic_search_limits (key, count, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET count = CASE WHEN expires_at <= ? THEN 1 ELSE count + 1 END,
        expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
        WHERE expires_at <= ? OR count < 30 RETURNING count`).get(key, now + 600000, now, now, now)
      await db.prepare("DELETE FROM topic_search_limits WHERE key IN (SELECT key FROM topic_search_limits WHERE expires_at <= ? LIMIT 100)").run(now)
      return !!row
    },
  }
}
interface SearchDependencies {
  secret: string
  now: () => number
  getCache: (key: string) => Promise<SearchReply | undefined>
  setCache: (key: string, reply: SearchReply) => Promise<void>
  takeQuota: (key: string, now: number) => Promise<boolean>
  fetchPage: (url: string) => Promise<string>
}
export function createSearchService(deps: SearchDependencies) {
  const pending = new Map<string, Promise<SearchReply>>()
  return async (input: unknown, client: string): Promise<SearchReply> => {
    const request = validateSearchRequest(input)
    if (!deps.secret) throw createError({ statusCode: 503, message: "主动搜索暂未配置，现有资讯筛选仍可使用" })
    const key = await searchCacheKey(request)
    const cached = await deps.getCache(key)
    const now = deps.now()
    if (cached && now - cached.updatedTime < (cached.items.length ? 1800000 : 300000)) return { ...cached, status: "success" }
    const existing = pending.get(key)
    if (existing) return existing
    const task = (async (): Promise<SearchReply> => {
      const quotaKey = await hmacDigest(deps.secret, `topic:${client}:${Math.floor(now / 600000)}`)
      if (!await deps.takeQuota(quotaKey, now)) throw createError({ statusCode: 429, message: "搜索较频繁，请稍后再试" })
      try {
        const url = new URL("https://www.baidu.com/s")
        url.search = new URLSearchParams({ rtt: request.sort === "latest" ? "4" : "1", bsst: "1", cl: "2", tn: "news", ie: "utf-8", word: request.q }).toString()
        const items = parseBaiduSearch(await deps.fetchPage(url.href), now)
        const reply: SearchReply = { id: "baidu", status: "success", items, updatedTime: now }
        await deps.setCache(key, reply)
        return reply
      } catch {
        if (cached) return { ...cached, status: "cache", notice: "搜索暂不可用，显示此前缓存" }
        throw createError({ statusCode: 502, message: "百度资讯搜索暂不可用，请前往平台搜索或稍后重试" })
      }
    })()
    pending.set(key, task)
    try {
      return await task
    } finally {
      pending.delete(key)
    }
  }
}
