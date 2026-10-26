import type { SourceID, SourceResponse } from "./types"
import type { FeedEntry } from "./portal"
import { articleDateLabel, articleSummary, mergeNews, timeLabel } from "./portal"
import { sources } from "./sources"

export interface Topic {
  id: string
  name: string
  include: string[]
  exclude: string[]
  scope: "all" | "selected"
  platforms: SourceID[]
  period: "24h" | "7d" | "30d" | "all"
  sort: "relevance" | "latest"
}
export interface TopicSettings {
  version: 1
  topics: Topic[]
  activeId?: string
}
export const TOPIC_KEY = "jingman-topic-settings-v1"
const validSources = Object.keys(sources).filter(id => !sources[id as SourceID].redirect) as SourceID[]
export const topicPlatforms = [...new Map(validSources.map(id => [sources[id].name, { id, name: sources[id].name }])).values()]
  .map(p => ({ ...p, id: validSources.find(id => sources[id].name === p.name)! }))
  .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) throw new Error("主题设置格式不正确")
  return value as Record<string, unknown>
}
function terms(value: unknown, required: boolean): string[] {
  if (!Array.isArray(value) || value.length > 20 || value.some(t => typeof t !== "string" || !t.trim() || t.trim().length > 40 || [...t].some(c => c.charCodeAt(0) < 32))) throw new Error("关键词最多20个，每个1至40字")
  const result = (value as string[]).map(t => t.trim()).filter((t, i, all) => all.findIndex(s => s.toLowerCase() === t.toLowerCase()) === i)
  if (required && !result.length) throw new Error("请填写至少一个包含词")
  return result
}
export function validateTopicSettings(value: unknown): TopicSettings {
  const data = object(value, ["version", "topics", "activeId"])
  if (data.version !== 1 || !Array.isArray(data.topics) || data.topics.length > 12) throw new Error("最多添加12个主题")
  const topics = data.topics.map((raw): Topic => {
    const t = object(raw, ["id", "name", "include", "exclude", "scope", "platforms", "period", "sort"])
    if (typeof t.id !== "string" || !/^topic-[\w-]{1,60}$/.test(t.id)) throw new Error("无效的主题标识")
    if (typeof t.name !== "string" || !t.name.trim() || t.name.trim().length > 24 || [...t.name].some(c => c.charCodeAt(0) < 32)) throw new Error("主题名称请输入1至24字")
    if (t.scope !== "all" && t.scope !== "selected") throw new Error("请选择平台范围")
    if (!Array.isArray(t.platforms) || new Set(t.platforms).size !== t.platforms.length || t.platforms.some(id => !topicPlatforms.some(p => p.id === id)) || (t.scope === "selected" && !t.platforms.length)) throw new Error("请至少选择一个有效平台")
    if (!["24h", "7d", "30d", "all"].includes(t.period as string) || !["relevance", "latest"].includes(t.sort as string)) throw new Error("时间或排序设置不正确")
    return { id: t.id, name: t.name.trim(), include: terms(t.include, true), exclude: terms(t.exclude, false), scope: t.scope, platforms: [...t.platforms] as SourceID[], period: t.period as Topic["period"], sort: t.sort as Topic["sort"] }
  })
  if (new Set(topics.map(t => t.id)).size !== topics.length || new Set(topics.map(t => t.name.toLowerCase())).size !== topics.length) throw new Error("主题名称或标识已存在")
  if (data.activeId !== undefined && !topics.some(t => t.id === data.activeId)) throw new Error("当前主题不存在")
  return { version: 1, topics, ...(typeof data.activeId === "string" ? { activeId: data.activeId } : {}) }
}
export function readTopics(storage: Pick<Storage, "getItem">): TopicSettings {
  try {
    return validateTopicSettings(JSON.parse(storage.getItem(TOPIC_KEY) ?? "{\"version\":1,\"topics\":[]}"))
  } catch {
    return { version: 1, topics: [] }
  }
}
export function writeTopics(storage: Pick<Storage, "setItem">, settings: TopicSettings): void {
  storage.setItem(TOPIC_KEY, JSON.stringify(validateTopicSettings(settings)))
}
export function topicSources(topic: Topic): SourceID[] {
  if (topic.scope === "all") return [...validSources]
  const names = topic.platforms.map(id => sources[id].name)
  return validSources.filter(id => names.includes(sources[id].name))
}
export const topicSubscriptionSources = ["policy", "dny123", "cifnews", "ikjzd", "marketplacepulse", "mofcom"] as const satisfies readonly SourceID[]
export function topicFeedSources(ids: readonly SourceID[], includeExisting: boolean): SourceID[] {
  return ids.filter(id => includeExisting || (topicSubscriptionSources as readonly SourceID[]).includes(id))
}
export function topicPlatformIds(topic: Topic): SourceID[] {
  return topic.scope === "all" ? [...topic.platforms, ...topicPlatforms.filter(p => !topic.platforms.includes(p.id)).map(p => p.id)] : topic.platforms
}
export function publicationTime(value: number | string | undefined): number {
  const time = typeof value === "number" ? value : value ? Date.parse(value) : 0
  return Number.isFinite(time) && time > 0 ? time : 0
}
function keywordMatches(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (/[a-z\d]/i.test(word[0]) && at > 0 && /[a-z\d]/i.test(text[at - 1])) continue
    if (/[a-z\d]/i.test(word.at(-1) ?? "") && /[a-z\d]/i.test(text[at + word.length] ?? "")) continue
    return true
  }
  return false
}
export function mergeTopicEntries(responses: readonly SourceResponse[], platform: SourceID | "all"): FeedEntry[] {
  return mergeNews(responses.filter(r => platform === "all" || sources[r.id].name === sources[platform].name))
}
export function searchProgressLabel(results: { status: "success" | "error" }[], expected: number): string {
  const success = results.filter(r => r.status === "success").length
  const errors = results.length - success
  return `${results.length < expected ? "搜索中" : errors ? success ? "部分搜索失败" : "自动搜索暂不可用" : "已自动搜索"}（成功${success}/${expected}，失败${errors}）`
}
export function topicEntryTime(entry: FeedEntry, search: boolean): string | undefined {
  if (!search) return articleDateLabel(entry.item) ?? (!publicationTime(entry.item.pubDate) ? "发布时间未确认" : undefined)
  const info = typeof entry.item.extra?.info === "string" ? entry.item.extra.info : "主题搜索"
  const date = timeLabel(entry.item.pubDate)
  return `${info} · ${date || "时间未确认"}${info.includes("约") && date ? "（搜索页估计）" : ""}`
}
export function filterTopicEntries(entries: FeedEntry[], topic: Topic, now = Date.now()): { known: FeedEntry[], unknown: FeedEntry[] } {
  const duration = { "24h": 86400000, "7d": 7 * 86400000, "30d": 30 * 86400000, "all": Infinity }[topic.period]
  const include = topic.include.map(t => t.toLowerCase())
  const exclude = topic.exclude.map(t => t.toLowerCase())
  const seen = new Set<string>()
  const filtered = entries.filter((entry) => {
    const text = `${entry.item.title} ${articleSummary(entry.item)}`.toLowerCase()
    if (!include.some(t => keywordMatches(text, t)) || exclude.some(t => keywordMatches(text, t)) || seen.has(entry.item.url)) return false
    const time = publicationTime(entry.item.pubDate)
    if (time && (time < now - duration || time > now + 300000)) return false
    seen.add(entry.item.url)
    return true
  })
  if (topic.sort === "latest") filtered.sort((a, b) => publicationTime(b.item.pubDate) - publicationTime(a.item.pubDate))
  else filtered.sort((a, b) => include.reduce((n, t) => n + Number(keywordMatches(b.item.title.toLowerCase(), t)) - Number(keywordMatches(a.item.title.toLowerCase(), t)), 0))
  return { known: filtered.filter(e => publicationTime(e.item.pubDate)), unknown: filtered.filter(e => !publicationTime(e.item.pubDate)) }
}
export function topicTextMatches(entry: FeedEntry, query: string): boolean {
  return !query.trim() || `${entry.item.title} ${entry.item.extra?.hover ?? ""} ${sources[entry.sourceId].name}`.toLowerCase().includes(query.trim().toLowerCase())
}
export function topicPlatformsWithContent(responses: readonly SourceResponse[], topic: Topic, query = "", now = Date.now()): SourceID[] {
  return topicPlatformIds(topic).filter((id) => {
    // Filter before deduplication so a shared article can keep both platforms visible.
    const matched = filterTopicEntries(mergeTopicEntries(responses, id), topic, now)
    return [...matched.known, ...matched.unknown].some(entry => topicTextMatches(entry, query))
  })
}
export function platformSearchLink(id: SourceID, keyword: string): string | undefined {
  const word = encodeURIComponent(keyword)
  const name = sources[id].name
  if (name === "微博") return `https://s.weibo.com/weibo?q=${word}`
  if (name === "知乎") return `https://www.zhihu.com/search?type=content&q=${word}`
  if (name === "哔哩哔哩") return `https://search.bilibili.com/all?keyword=${word}`
  if (name === "百度热搜") return `https://www.baidu.com/s?wd=${word}`
  if (name === "百度贴吧") return `https://tieba.baidu.com/f/search/res?ie=utf-8&qw=${word}`
  if (name === "AMZ123") return `https://www.amz123.com/search?keyword=${word}`
  if (name === "华尔街见闻") return `https://wallstreetcn.com/search?q=${word}`
  if (name === "Github") return `https://github.com/search?type=repositories&q=${word}`
  return undefined
}
