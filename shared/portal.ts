import type { ColumnID, NewsItem, SourceID, SourceResponse } from "./types"
import { sources } from "./sources"

export interface FeedEntry {
  key: string
  sourceId: SourceID
  item: NewsItem
  updatedTime: number | string
  cached: boolean
}

export const featuredSources = ["amz123", "cls-hot", "ithome", "github-trending-today"] as SourceID[]
export const hottestPrioritySources = ["amz123", "dny123", "cifnews", "ikjzd", "marketplacepulse", "xiaoyuzhou-crossborder", "policy"] as SourceID[]
export const quickSources = ["cls-telegraph", "amz123", "aihot", "wallstreetcn-quick"] as SourceID[]
export const navigation = [
  { id: "hottest", label: "今日热点", icon: "i-ph:house-fill" },
  { id: "focus", label: "我的关注", icon: "i-ph:user-circle" },
] as const

export function safeWebUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return
  try {
    const url = new URL(value)
    if (url.protocol === "https:" || url.protocol === "http:") return url.href
  } catch {}
}

export function articleSummary(item: NewsItem): string {
  return (item.extra?.hover ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}
export function articleDateLabel(item: NewsItem): string | undefined {
  if (!item.pubDate || !Number.isFinite(new Date(item.pubDate).getTime())) return
  const kind = item.extra?.dateKind === "updated" ? "更新" : "发布"
  if (item.extra?.datePrecision === "day") {
    const day = new Date(item.pubDate).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" })
    return `${day} ${kind}（原文仅标日期）`
  }
  if (item.extra?.dateKind === "updated") return `${timeLabel(item.pubDate)} 更新`
}

export function articleImage(item: NewsItem): string | undefined {
  const icon = item.extra?.icon
  return safeWebUrl(typeof icon === "string" ? icon : icon && icon.url)
}

export function getViewSources(view: ColumnID, followed: readonly string[]): SourceID[] {
  const canonical = (ids: readonly string[]) => [...new Set(ids.flatMap((id) => {
    const source = sources[id as SourceID]
    return source ? [source.redirect ?? id as SourceID] : []
  }))]
  if (view === "focus") return canonical(followed)
  if (view === "hottest") return canonical(hottestPrioritySources)
  if (view === "updated") return canonical([...featuredSources, "wallstreetcn-hot"])
  if (view === "realtime") return canonical([...quickSources, "ithome", "zaobao"])
  if (view === "finance") return canonical(["mofcom", "policy", ...hottestPrioritySources])
  if (view === "china") return canonical(["nowcoder", "chongbuluo-latest", "chongbuluo-hot", "freebuf", "qqvideo-tv-hotsearch"])
  const related = Object.entries(sources).filter(([, source]) => source.column === view && !source.redirect).map(([id]) => id)
  const priority = [...featuredSources, ...quickSources, "wallstreetcn-hot"].filter(id => related.includes(id))
  return canonical([...priority, ...related]).slice(0, 8)
}

export function mergeNews(responses: readonly SourceResponse[], options: { source?: string, query?: string, sortByTime?: boolean } = {}): FeedEntry[] {
  const lists = responses.filter(response => !options.source || response.id === options.source)
  const seen = new Set<string>()
  const result: FeedEntry[] = []
  const query = options.query?.trim().toLocaleLowerCase()
  const maxLength = Math.max(0, ...lists.map(response => response.items.length))
  for (let rank = 0; rank < maxLength; rank++) {
    for (const response of lists) {
      const item = response.items[rank]
      if (!item?.title) continue
      const url = safeWebUrl(item.url)
      if (!url || seen.has(url)) continue
      const source = sources[response.id]
      if (query && !`${item.title} ${source?.name ?? ""} ${articleSummary(item)}`.toLocaleLowerCase().includes(query)) continue
      seen.add(url)
      result.push({ key: `${response.id}:${item.id}`, sourceId: response.id, item: { ...item, url, pubDate: item.pubDate ?? item.extra?.date }, updatedTime: response.updatedTime, cached: response.status === "cache" })
    }
  }
  if (options.sortByTime) {
    const time = (value: NewsItem["pubDate"]) => typeof value === "number" ? value : value ? Date.parse(value) || 0 : 0
    result.sort((a, b) => time(b.item.pubDate) - time(a.item.pubDate))
  }
  return result
}

export function timeLabel(value: number | string | undefined, clock = false): string {
  if (!value) return ""
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  return date.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", ...(clock ? { hour: "2-digit", minute: "2-digit", hour12: false } : { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) })
}
