import type { SourceID, SourceResponse } from "./types"
import type { Topic } from "./topic"
import { topicPlatforms } from "./topic"
import { sources } from "./sources"

export interface WebSearchRequest {
  q: string
  period: Topic["period"]
  sort: Topic["sort"]
  platforms: SourceID[]
}
export interface WebSearchReply {
  provider: "bocha"
  status: "success" | "cache"
  responses: SourceResponse[]
  updatedTime: number
  notice?: string
}
export interface TopicSearchBatch {
  responses: SourceResponse[]
  web?: WebSearchReply
}
export function webSearchPayload(value: unknown): TopicSearchBatch {
  const r = value as WebSearchReply | undefined
  if (!r || r.provider !== "bocha" || !["success", "cache"].includes(r.status) || !Number.isFinite(r.updatedTime) || !Array.isArray(r.responses) || r.responses.some(row => !row || !sources[row.id] || !Array.isArray(row.items))) throw new Error("跨站搜索返回格式异常")
  return { responses: r.responses, web: r }
}
export function webReplyLabel(reply: WebSearchReply): string {
  if (reply.status !== "cache") return "已获取跨站索引"
  return `${reply.notice || "跨站搜索暂不可用，显示此前索引缓存"} · 缓存获取于${new Date(reply.updatedTime).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}`
}
export function validateWebSearch(value: unknown): WebSearchRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("跨站搜索参数不正确")
  const r = value as Record<string, unknown>
  if (Object.keys(r).some(k => !["q", "period", "sort", "platforms"].includes(k)) || typeof r.q !== "string" || !r.q.trim() || r.q.trim().length > 40 || [...r.q].some(c => c.charCodeAt(0) < 32)
    || !["24h", "7d", "30d", "all"].includes(r.period as string) || !["relevance", "latest"].includes(r.sort as string)
    || !Array.isArray(r.platforms) || !r.platforms.length || r.platforms.length > topicPlatforms.length || r.platforms.some(id => !topicPlatforms.some(p => p.id === id))) {
    throw new Error("跨站搜索参数不正确")
  }
  return { q: r.q.trim(), period: r.period as Topic["period"], sort: r.sort as Topic["sort"], platforms: [...new Set(r.platforms)].sort() as SourceID[] }
}
export function platformWebDomains(id: SourceID): string[] {
  const source = sources[id]
  if (!source?.home) return []
  if (source.name === "微博") return ["weibo.com", "weibo.cn"]
  try {
    const url = new URL(source.home)
    return /^https?:$/.test(url.protocol) ? [url.hostname.replace(/^www\./, "")] : []
  } catch {
    return []
  }
}
export function webSearchDomains(ids: SourceID[]): string[] {
  return [...new Set(ids.flatMap(platformWebDomains))].sort()
}
export function webResultSource(url: URL, ids: SourceID[]): SourceID | undefined {
  return ids.flatMap(id => platformWebDomains(id).filter(host => url.hostname === host || url.hostname.endsWith(`.${host}`)).map(host => ({ id, host }))).sort((a, b) => b.host.length - a.host.length)[0]?.id
}
