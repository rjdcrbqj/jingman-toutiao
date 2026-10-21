import type { Database } from "db0"
import type { SourceID, SourceResponse } from "@shared/types"
import type { WebSearchReply } from "@shared/topic-web-search"
import { validateWebSearch, webResultSource, webSearchDomains } from "@shared/topic-web-search"
import { createError } from "h3"
import * as cheerio from "cheerio"
import { hmacDigest, sha256 } from "../account/security"

export function dailySearchLimit(value: string | undefined): number {
  if (value === undefined) return 100
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : 0
}
export function parseWebSearch(json: string, request: ReturnType<typeof validateWebSearch>, now: number): SourceResponse[] {
  const data = JSON.parse(json)
  if (data?.code !== 200 || !Array.isArray(data.data?.webPages?.value)) throw new Error("跨站搜索返回格式异常")
  const clean = (value: unknown, size: number) => typeof value === "string" ? cheerio.load(value, null, false).text().replace(/\s+/g, " ").trim().slice(0, size) : ""
  const grouped = new Map<SourceID, SourceResponse>()
  const seen = new Set<string>()
  let validRows = 0
  for (const raw of data.data.webPages.value.slice(0, 50)) {
    if (!raw || typeof raw !== "object" || typeof raw.url !== "string" || raw.url.length > 2048) continue
    let url: URL
    try {
      url = new URL(raw.url)
    } catch {
      continue
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || seen.has(url.href)) continue
    const title = clean(raw.name, 500)
    if (!title) continue
    validRows++
    const id = webResultSource(url, request.platforms)
    if (!id) continue
    const date = typeof raw.datePublished === "string" && /^\d{4}-\d{2}-\d{2}(?:$|T.*(?:Z|[+-]\d{2}:?\d{2})$)/.test(raw.datePublished) ? Date.parse(raw.datePublished.length === 10 ? `${raw.datePublished}T00:00:00+08:00` : raw.datePublished) : 0
    const pubDate = Number.isFinite(date) && date > 0 && date <= now + 300000 ? date : undefined
    seen.add(url.href)
    if (!grouped.has(id)) grouped.set(id, { id, status: "success", updatedTime: now, items: [] })
    grouped.get(id)!.items.push({ id: url.href, title, url: url.href, ...(pubDate ? { pubDate } : {}), extra: { hover: clean(raw.summary || raw.snippet, 200), info: "博查索引 · 网页标注时间" } })
  }
  if (data.data.webPages.value.length && !validRows) throw new Error("跨站搜索未返回有效网页结构")
  return [...grouped.values()]
}
export function createWebSearchStore(db: Database) {
  return {
    getCache: async (key: string): Promise<WebSearchReply | undefined> => {
      const row = await db.prepare("SELECT data, updated FROM cache WHERE id = ?").get(key) as { data: string, updated: number } | undefined
      if (row) return { provider: "bocha", status: "success", responses: JSON.parse(row.data), updatedTime: row.updated }
    },
    setCache: async (key: string, reply: WebSearchReply) => {
      await db.prepare("INSERT OR REPLACE INTO cache (id, data, updated) VALUES (?, ?, ?)").run(key, JSON.stringify(reply.responses), reply.updatedTime)
    },
    takeQuota: async (key: string, now: number, limit: number, expiresAt: number) => {
      const row = await db.prepare(`INSERT INTO topic_search_limits (key, count, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET count = CASE WHEN expires_at <= ? THEN 1 ELSE count + 1 END,
        expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
        WHERE expires_at <= ? OR count < ? RETURNING count`).get(key, expiresAt, now, now, now, limit)
      await db.prepare("DELETE FROM topic_search_limits WHERE key IN (SELECT key FROM topic_search_limits WHERE expires_at <= ? LIMIT 100)").run(now)
      return !!row
    },
  }
}
interface WebSearchDependencies {
  key: string
  secret: string
  dailyLimit: number
  now: () => number
  getCache: (key: string) => Promise<WebSearchReply | undefined>
  setCache: (key: string, reply: WebSearchReply) => Promise<void>
  takeQuota: (key: string, now: number, limit: number, expiresAt: number) => Promise<boolean>
  fetchSearch: (body: { query: string, freshness: string, include: string, count: number, summary: boolean }) => Promise<string>
}
export function createWebSearchService(deps: WebSearchDependencies) {
  const pending = new Map<string, Promise<WebSearchReply>>()
  return async (input: unknown, client: string): Promise<WebSearchReply> => {
    let request: ReturnType<typeof validateWebSearch>
    try {
      request = validateWebSearch(input)
    } catch {
      throw createError({ statusCode: 400, message: "跨站搜索参数不正确" })
    }
    if (!deps.key || !deps.secret || !deps.dailyLimit) throw createError({ statusCode: 503, message: "跨站搜索尚未开通，现有站内搜索仍可使用" })
    const cacheKey = `topic-web:v1:${await sha256(JSON.stringify(request))}`
    const now = deps.now()
    const cached = await deps.getCache(cacheKey)
    if (cached && now - cached.updatedTime < (cached.responses.some(r => r.items.length) ? 1800000 : 300000)) return cached
    const existing = pending.get(cacheKey)
    if (existing) return existing
    const task = (async (): Promise<WebSearchReply> => {
      const day = Math.floor((now + 28800000) / 86400000)
      const personal = await hmacDigest(deps.secret, `web:client:${client}:${Math.floor(now / 600000)}`)
      const global = await hmacDigest(deps.secret, `web:daily:${day}`)
      if (!await deps.takeQuota(personal, now, 10, now + 600000) || !await deps.takeQuota(global, now, deps.dailyLimit, (day + 1) * 86400000 - 28800000)) throw createError({ statusCode: 429, message: "跨站搜索次数已达上限，请稍后再试；现有站内搜索仍可使用" })
      try {
        const page = await deps.fetchSearch({ query: request.q, freshness: ({ "24h": "oneDay", "7d": "oneWeek", "30d": "oneMonth", "all": "noLimit" })[request.period], include: webSearchDomains(request.platforms).join("|"), count: 50, summary: true })
        const reply: WebSearchReply = { provider: "bocha", status: "success", responses: parseWebSearch(page, request, now), updatedTime: now }
        await deps.setCache(cacheKey, reply)
        return reply
      } catch (error) {
        if (cached) return { ...cached, status: "cache", responses: cached.responses.map(r => ({ ...r, status: "cache" })), notice: "跨站搜索暂不可用，显示此前索引缓存" }
        const failure = error as { response?: { status?: number }, data?: { message?: unknown, msg?: unknown } }
        if ([402, 403].includes(failure.response?.status ?? 0) && /余额|额度|充值|quota|balance|credit|insufficient/i.test(String(failure.data?.message || failure.data?.msg || ""))) throw createError({ statusCode: 503, message: "跨站搜索服务额度不足，站内搜索仍可使用", data: { reason: "provider_quota" } })
        if (failure.response?.status === 401) throw createError({ statusCode: 503, message: "跨站搜索服务配置暂不可用", data: { reason: "provider_auth" } })
        throw createError({ statusCode: 502, message: "跨站搜索暂不可用，请稍后再试或联系管理员检查服务配置" })
      }
    })()
    pending.set(cacheKey, task)
    try {
      return await task
    } finally {
      pending.delete(cacheKey)
    }
  }
}
