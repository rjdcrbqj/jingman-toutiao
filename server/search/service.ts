import type { Database } from "db0"
import type { RSSHubPlatform, SearchReply, SearchRequest } from "@shared/topic-search"
import type { NewsItem } from "@shared/types"
import { isRSSHubPlatform, searchProviders } from "@shared/topic-search"
import { createError } from "h3"
import { hmacDigest, sha256 } from "../account/security"
import { parseAmzSearch, parseGithubSearch, parseWallstreetSearch } from "./adapters"

export function validateSearchRequest(value: unknown): SearchRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw createError({ statusCode: 400, message: "搜索参数不正确" })
  const r = value as Record<string, unknown>
  if (Object.keys(r).some(k => !["platform", "q", "period", "sort"].includes(k)) || !Object.hasOwn(searchProviders, r.platform as string) || typeof r.q !== "string" || !r.q.trim() || r.q.trim().length > 40 || [...r.q].some(c => c.charCodeAt(0) < 32)
    || !["24h", "7d", "30d", "all"].includes(r.period as string) || !["relevance", "latest"].includes(r.sort as string)) {
    throw createError({ statusCode: 400, message: "搜索参数不正确" })
  }
  return { platform: r.platform as SearchRequest["platform"], q: r.q.trim(), period: r.period as SearchRequest["period"], sort: r.sort as SearchRequest["sort"] }
}
export async function searchCacheKey(request: SearchRequest): Promise<string> {
  return `topic-search:${await sha256(JSON.stringify([request.platform, request.q.toLowerCase(), request.period, request.sort, ...(isRSSHubPlatform(request.platform) ? ["rsshub-v1"] : [])]))}`
}
export function createSearchStore(db: Database) {
  return {
    getCache: async (key: string, id: SearchReply["id"]): Promise<SearchReply | undefined> => {
      const row = await db.prepare("SELECT data, updated FROM cache WHERE id = ?").get(key) as { data: string, updated: number } | undefined
      if (row) return { id, status: "success", items: JSON.parse(row.data), updatedTime: row.updated }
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
  getCache: (key: string, id: SearchReply["id"]) => Promise<SearchReply | undefined>
  setCache: (key: string, reply: SearchReply) => Promise<void>
  takeQuota: (key: string, now: number) => Promise<boolean>
  fetchPage: (url: string, options?: { method: "POST", body: Record<string, unknown> }) => Promise<string>
  fetchRSSHub?: (platform: RSSHubPlatform, q: string) => Promise<NewsItem[]>
}
export function createSearchService(deps: SearchDependencies) {
  const pending = new Map<string, Promise<SearchReply>>()
  return async (input: unknown, client: string): Promise<SearchReply> => {
    const request = validateSearchRequest(input)
    if (!deps.secret) throw createError({ statusCode: 503, message: "主动搜索暂未配置，现有资讯筛选仍可使用" })
    if (isRSSHubPlatform(request.platform) && !deps.fetchRSSHub) throw createError({ statusCode: 503, message: "订阅搜索尚未配置", data: { reason: "rsshub_unconfigured" } })
    const key = await searchCacheKey(request)
    const id = searchProviders[request.platform].id
    const cached = await deps.getCache(key, id)
    const now = deps.now()
    if (cached && now - cached.updatedTime < (cached.items.length ? 1800000 : 300000)) return { ...cached, status: "success" }
    const existing = pending.get(key)
    if (existing) return existing
    const task = (async (): Promise<SearchReply> => {
      const quotaKey = await hmacDigest(deps.secret, `topic:${client}:${Math.floor(now / 600000)}`)
      if (!await deps.takeQuota(quotaKey, now)) throw createError({ statusCode: 429, message: "搜索较频繁，请稍后再试" })
      try {
        let items: NewsItem[]
        if (isRSSHubPlatform(request.platform)) {
          items = await deps.fetchRSSHub!(request.platform, request.q)
        } else {
          const url = new URL(({ github: "https://api.github.com/search/repositories", amz123: "https://api.amz123.com/global_search/v1/web/search", wallstreetcn: "https://api-one-wscn.awtmt.com/apiv1/search/article" })[request.platform])
          if (request.platform === "github") {
            url.search = new URLSearchParams({ q: request.q, per_page: "20", ...(request.sort === "latest" ? { sort: "updated", order: "desc" } : {}) }).toString()
          } else if (request.platform === "wallstreetcn") {
            url.search = new URLSearchParams({ query: request.q, cursor: "", limit: "20", vip_type: "" }).toString()
          }
          const options = request.platform === "amz123" ? { method: "POST" as const, body: { type: 1, keyword: request.q, page: { num: 1, size: 20, sort: { condition: "updated_at", order: -1 } } } } : undefined
          const page = await deps.fetchPage(url.href, options)
          items = request.platform === "github" ? parseGithubSearch(page) : request.platform === "amz123" ? parseAmzSearch(page, now) : parseWallstreetSearch(page, now)
        }
        const reply: SearchReply = { id, status: "success", items, updatedTime: now }
        await deps.setCache(key, reply)
        return reply
      } catch (error) {
        if (cached) return { ...cached, status: "cache", notice: "搜索暂不可用，显示此前缓存" }
        const status = (error as { response?: { status?: number } })?.response?.status
        throw createError({ statusCode: 502, message: `${searchProviders[request.platform].name}搜索暂不可用，请前往平台搜索或稍后重试`, data: { reason: status ? `upstream_http_${status}` : error instanceof Error && error.name.includes("Timeout") ? "upstream_timeout" : "invalid_page_or_connection" } })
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
