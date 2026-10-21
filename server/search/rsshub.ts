import type { NewsItem } from "@shared/types"
import type { RSSHubPlatform } from "@shared/topic-search"
import * as cheerio from "cheerio"
import { XMLParser, XMLValidator } from "fast-xml-parser"
import { createError } from "h3"
import md5 from "md5"

const origin = "https://jingman-rsshub-test.zhangxiao-studio-2026.workers.dev"
const routes = { weibo: "/weibo/keyword/", baidu: "/baidu/search/", tieba: "/baidu/tieba/search/" }
export function rsshubSearchURL(platform: RSSHubPlatform, q: string, key: string): string {
  if (!Object.hasOwn(routes, platform) || !key || /^\.{1,2}$/.test(q)) throw new Error("订阅搜索配置不正确")
  const url = new URL(routes[platform] + encodeURIComponent(q), origin)
  url.searchParams.set("code", md5(url.pathname + key))
  return url.href
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string") return ""
  const $ = cheerio.load(value, null, false)
  $("script, style").remove()
  return $.text().replace(/\s+/g, " ").trim().slice(0, max)
}
export function parseRSSHubSearch(xml: string, platform: RSSHubPlatform, now: number): NewsItem[] {
  if (xml.length > 2000000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("订阅搜索返回格式异常")
  const channel = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml)?.rss?.channel
  if (!channel || typeof channel !== "object" || typeof channel.title !== "string") throw new Error("订阅搜索没有返回有效RSS")
  const raw = channel.item == null ? [] : Array.isArray(channel.item) ? channel.item : [channel.item]
  const seen = new Set<string>()
  let advertisements = 0
  const items: NewsItem[] = []
  for (const row of raw) {
    if (!row || typeof row !== "object") continue
    const title = text(row.title, 500)
    let url: URL
    try {
      url = new URL(row.link)
    } catch {
      continue
    }
    if (!title || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) continue
    if (platform === "weibo" && !["weibo.com", "www.weibo.com", "m.weibo.cn", "weibo.cn"].includes(url.hostname)) continue
    if (platform === "tieba" && (url.hostname !== "tieba.baidu.com" || !/^\/p\/\d+\/?$/.test(url.pathname))) continue
    if (platform === "baidu" && ["baidu.com", "www.baidu.com"].includes(url.hostname) && /^\/(?:baidu|adrc)\.php$/i.test(url.pathname)) {
      advertisements++
      continue
    }
    if (seen.has(url.href)) continue
    seen.add(url.href)
    const date = typeof row.pubDate === "string" ? Date.parse(row.pubDate) : Number.NaN
    const pubDate = Number.isFinite(date) && date > 0 && date <= now + 300000 ? date : undefined
    items.push({ id: url.href, title, url: url.href, ...(pubDate ? { pubDate } : {}), extra: { hover: text(row.description, 200), info: `${platform === "baidu" ? "网页搜索" : platform === "tieba" ? "帖子搜索" : "关键词搜索"} · RSSHub · ${pubDate ? "原文发布时间" : "发布时间未确认"}` } })
    if (items.length >= 20) break
  }
  if (raw.length && !items.length && !advertisements) throw new Error("订阅搜索结果结构已变化")
  return items
}
export function createRSSHubSearch(deps: { key: string, now: () => number, fetchText: (url: string) => Promise<string> }) {
  return async (platform: RSSHubPlatform, q: string): Promise<NewsItem[]> => {
    if (!deps.key) throw createError({ statusCode: 503, message: "RSSHub搜索尚未配置" })
    try {
      return parseRSSHubSearch(await deps.fetchText(rsshubSearchURL(platform, q, deps.key)), platform, deps.now())
    } catch {
      // Never propagate upstream URLs: they contain the protected route signature.
      throw createError({ statusCode: 502, message: "RSSHub搜索暂不可用，请稍后重试" })
    }
  }
}
