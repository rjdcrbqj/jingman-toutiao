import type { NewsItem } from "@shared/types"
import { load } from "cheerio"
import { XMLParser, XMLValidator } from "fast-xml-parser"

function plain(value: unknown, limit = 200): string {
  if (typeof value !== "string") return ""
  const $ = load(value)
  $("script,style,iframe").remove()
  return [...$.root().text()].map(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c).join("").replace(/\s+/g, " ").trim().slice(0, limit)
}
function originalURL(value: unknown, host: string, path: RegExp): string | undefined {
  if (typeof value !== "string") return
  try {
    const url = new URL(value, `https://www.${host}`)
    if (!/^https?:$/.test(url.protocol) || ![host, `www.${host}`].includes(url.hostname) || url.username || url.password || url.port || !path.test(url.pathname)) return
    return `https://www.${host}${url.pathname}`
  } catch {}
}
function published(value: unknown, now: number, china = false): number | undefined {
  if (typeof value !== "string") return
  let time: number
  if (china) {
    const date = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(value.trim())
    if (!date) return
    const [year, month, day, hour, minute, second] = date.slice(1).map(v => Number(v || 0))
    const local = Date.UTC(year, month - 1, day, hour, minute, second)
    const check = new Date(local)
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return
    time = local - 8 * 3600000
  } else {
    time = Date.parse(value)
  }
  return Number.isFinite(time) && time > 0 && time <= now + 300000 ? time : undefined
}
function finish(items: NewsItem[]): NewsItem[] {
  const unique = [...new Map(items.map(item => [item.url, item])).values()]
  if (!unique.length) throw new Error("公开资讯来源未返回有效条目，请稍后重试")
  return unique.sort((a, b) => Number(b.pubDate || 0) - Number(a.pubDate || 0)).slice(0, 30)
}
function makeItem(url: string | undefined, title: unknown, date: number | undefined, summary: unknown, info?: string): NewsItem | undefined {
  const text = plain(title, 500)
  if (!url || !text) return
  const hover = plain(summary)
  return { id: url, title: text, url, ...(date ? { pubDate: date } : {}), extra: { ...(hover ? { hover } : {}), ...(info ? { info } : {}) } }
}
export function parseCifnews(html: string, now = Date.now()): NewsItem[] {
  const $ = load(html)
  const items: NewsItem[] = []
  $(".cif-article").each((_, element) => {
    const row = $(element)
    const title = row.find(".cif-article__tit").first()
    const href = title.attr("href") || title.closest("a").attr("href") || row.find("a[href*=\"/article/\"]").first().attr("href")
    const date = row.find("[data-cifnews-time]").first().attr("data-cifnews-time") || row.find(".cif-article__binfo").text().match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)?.[0]
    const item = makeItem(originalURL(href, "cifnews.com", /^\/article\/\d+\/?$/), title.text(), published(date, now, true), row.find(".cif-article__desc").html())
    if (item) items.push(item)
  })
  return finish(items)
}
export function parseDny123(html: string, now = Date.now()): NewsItem[] {
  const $ = load(html)
  const items: NewsItem[] = []
  $(".ugc-article-detail").each((_, element) => {
    const row = $(element)
    const title = row.find("a.ugc-article-title").first()
    const date = row.find(".ugc-article-bottom > .ugc-title-color").first().text().trim()
    // DNY123 renders UTC in its server HTML; its browser app converts to local time.
    const time = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(date) ? published(date, now, true) : undefined
    const utcTime = time === undefined ? undefined : time + 8 * 3600000
    const item = makeItem(originalURL(title.attr("href"), "dny123.com", /^\/t\/[a-z\d]+\/?$/i), title.text(), utcTime && utcTime <= now + 300000 ? utcTime : undefined, row.find(".ugc-article-description").html())
    if (item) items.push(item)
  })
  return finish(items)
}
export function parseIkjzd(html: string, now = Date.now()): NewsItem[] {
  const $ = load(html)
  const items: NewsItem[] = []
  $("li:has(a.title)").each((_, element) => {
    const row = $(element)
    const a = row.find("a.title").first()
    const item = makeItem(originalURL(a.attr("href"), "ikjzd.com", /^\/articles\/\d+\/?$/), a.text(), published(row.find(".time").first().text(), now, true), row.find(".desc").html())
    if (item) items.push(item)
  })
  return finish(items)
}
export function parseMofcom(html: string, now = Date.now()): NewsItem[] {
  const $ = load(html)
  const items: NewsItem[] = []
  $(".policy-list li").each((_, element) => {
    const row = $(element)
    const a = row.find("a").first()
    const item = makeItem(originalURL(a.attr("href"), "mofcom.gov.cn", /^\/(?:zwgk\/)?zcfb\/(?:[\w-]+\/)*art\/\d{4}\/art_[a-f\d]+\.html$/), a.text(), published(row.find("span").first().text(), now, true), row.find("em").text(), "政策原文 · 原文仅标日期")
    if (item) items.push({ ...item, extra: { ...item.extra, datePrecision: "day" } })
  })
  return finish(items)
}
export function parseMarketplacePulse(xml: string, now = Date.now()): NewsItem[] {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("官方订阅格式异常")
  const data = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", textNodeName: "$text", processEntities: true }).parse(xml)
  const raw = data?.feed?.entry
  const rows = Array.isArray(raw) ? raw : raw ? [raw] : []
  const text = (v: unknown): string => typeof v === "string" ? v : v && typeof v === "object" && "$text" in v ? String(v.$text) : ""
  const items: NewsItem[] = []
  for (const row of rows) {
    const links = Array.isArray(row.link) ? row.link : row.link ? [row.link] : []
    const link = links.find((link: { rel?: string, href?: string }) => link.rel === "alternate" || !link.rel)?.href
    const originalDate = text(row.published) || text(row.updated)
    const item = makeItem(originalURL(link, "marketplacepulse.com", /^\/articles\/[\w-]+\/?$/), text(row.title), published(originalDate, now), text(row.summary), row.published ? "英文原文" : "英文原文 · 原站更新")
    if (item) items.push({ ...item, extra: { ...item.extra, dateKind: row.published ? "published" : "updated" } })
  }
  return finish(items)
}
