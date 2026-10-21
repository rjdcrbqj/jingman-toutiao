import type { NewsItem } from "@shared/types"
import * as cheerio from "cheerio"

function plain(value: unknown, max = 200): string {
  return typeof value === "string" ? cheerio.load(value, null, false).text().replace(/\s+/g, " ").trim().slice(0, max) : ""
}
function published(seconds: unknown, now: number): number | undefined {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 && seconds * 1000 <= now + 300000 ? seconds * 1000 : undefined
}
function articleUrl(value: unknown, origin: string, pattern: RegExp): string | undefined {
  if (typeof value !== "string") return
  try {
    const url = new URL(value)
    if (url.origin === origin && !url.username && !url.password && pattern.test(url.pathname)) return `${url.origin}${url.pathname}`
  } catch {}
}
export function parseAmzSearch(json: string, now: number): NewsItem[] {
  const data = JSON.parse(json)?.data
  if (!data || !Array.isArray(data.rows)) throw new Error("AMZ123搜索未返回有效结果")
  const seen = new Set<string>()
  const items = data.rows.flatMap((raw: Record<string, any> | null) => {
    if (!raw || typeof raw !== "object") return []
    const url = articleUrl(raw.target_url, "https://www.amz123.com", /^\/(?:t|kx)\/[\w-]+\/?$/)
    const title = plain(raw.title, 500)
    if (!url || !title || seen.has(url)) return []
    seen.add(url)
    const pubDate = published(raw.extra_data?.published_at, now)
    return [{ id: url, title, url, ...(pubDate ? { pubDate } : {}), extra: { hover: plain(raw.description), info: "站内搜索 · 原文发布时间" } }]
  }).slice(0, 20)
  if (data.rows.length && !items.length) throw new Error("AMZ123搜索结果结构已变化")
  return items
}
export function parseWallstreetSearch(json: string, now: number): NewsItem[] {
  const data = JSON.parse(json)
  if (data?.code !== 20000 || !Array.isArray(data.data?.items)) throw new Error("华尔街见闻搜索未返回有效结果")
  const seen = new Set<string>()
  const items = data.data.items.flatMap((raw: Record<string, any> | null) => {
    if (!raw || typeof raw !== "object") return []
    const url = articleUrl(raw.uri, "https://wallstreetcn.com", /^\/articles\/\d+\/?$/)
    const title = plain(raw.title, 500)
    if (!url || !title || seen.has(url)) return []
    seen.add(url)
    const pubDate = published(raw.display_time, now)
    return [{ id: url, title, url, ...(pubDate ? { pubDate } : {}), extra: { hover: plain(raw.content_short || raw.content), info: "站内搜索 · 原文发布时间" } }]
  }).slice(0, 20)
  if (data.data.items.length && !items.length) throw new Error("华尔街见闻搜索结果结构已变化")
  return items
}

export function parseGithubSearch(json: string): NewsItem[] {
  const data = JSON.parse(json)
  if (!data || !Array.isArray(data.items)) throw new Error("GitHub搜索未返回有效结果")
  return data.items.flatMap((raw: Record<string, unknown>) => {
    if (typeof raw.full_name !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(raw.full_name) || raw.html_url !== `https://github.com/${raw.full_name}`) return []
    const time = typeof raw.updated_at === "string" ? Date.parse(raw.updated_at) : 0
    return [{ id: raw.full_name, title: raw.full_name, url: raw.html_url, ...(Number.isFinite(time) && time > 0 ? { pubDate: time } : {}), extra: { hover: typeof raw.description === "string" ? raw.description.slice(0, 200) : "", info: `项目更新 · ${typeof raw.stargazers_count === "number" ? raw.stargazers_count : 0} stars` } }]
  }).slice(0, 20)
}

function searchTime(text: string, now: number): number | undefined {
  const relative = /^(\d+)\s*(分钟|小时|天)前$/.exec(text)
  if (relative) return now - Number(relative[1]) * ({ 分钟: 60000, 小时: 3600000, 天: 86400000 }[relative[2]] ?? 0)
  if (text === "刚刚") return now
  const date = /^(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?$/.exec(text)
  if (!date) return
  const iso = `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}T${(date[4] || "00").padStart(2, "0")}:${date[5] || "00"}:00+08:00`
  const time = Date.parse(iso)
  return Number.isFinite(time) && time <= now + 300000 ? time : undefined
}
export function parseBaiduSearch(html: string, now: number): NewsItem[] {
  const $ = cheerio.load(html)
  if (!$("title").text().includes("百度资讯搜索") || !$("#content_left").length || /百度安全验证/.test($("title").text())) throw new Error("百度资讯搜索被限制或页面结构已变化")
  const rows = $("#content_left [tpl='news-normal'], #content_left .result:has(h3)")
  const seen = new Set<string>()
  const items: NewsItem[] = []
  rows.each((_, element) => {
    const row = $(element)
    const link = row.find("h3 a").first()
    const title = link.text().replace(/\s+/g, " ").trim().slice(0, 500)
    const raw = link.attr("href")
    let url: URL
    try {
      url = new URL(raw ?? "")
    } catch {
      return
    }
    if (!title || !["https:", "http:"].includes(url.protocol) || url.username || url.password || seen.has(url.href)) return
    seen.add(url.href)
    const timeText = row.find("[aria-label^='发布于：']").first().text().trim() || row.find(".c-author").text().match(/\d{4}年\d{1,2}月\d{1,2}日\s+\d{1,2}:\d{2}/)?.[0] || ""
    const publisher = row.find("[aria-label^='新闻来源：']").first().text().trim() || row.find(".c-author").text().replace(timeText, "").trim()
    const summary = row.find("[aria-label^='摘要 ']").first().text().replace(/\s+/g, " ").trim().slice(0, 200)
    const pubDate = searchTime(timeText, now)
    items.push({ id: url.href, title, url: url.href, ...(pubDate ? { pubDate } : {}), extra: { hover: `${publisher ? `原始发布方：${publisher}。` : ""}${summary}`, info: timeText ? `搜索页时间：${/前$|刚刚/.test(timeText) ? "约" : ""}${timeText}` : "发布时间未确认" } })
  })
  if (!items.length && !/没有找到|未找到|没有相关结果/.test($("#content_left").text())) throw new Error("百度资讯搜索未返回有效结果，不能确认为空列表")
  return items.slice(0, 20)
}
