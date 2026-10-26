import type { NewsItem } from "@shared/types"
import { load } from "cheerio"

const departments = /商务部|海关总署|税务总局|财政部|(?:中国)?人民银行|交通运输部/
const relevant = /跨境(?:电子商务|电商)|海外仓|丝路电商/
const officialDomains = ["gov.cn", "mofcom.gov.cn", "customs.gov.cn", "chinatax.gov.cn", "mof.gov.cn", "pbc.gov.cn", "mot.gov.cn"]
function text(value: unknown, limit = 500): string {
  if (typeof value !== "string") return ""
  const $ = load(value)
  $("script,style,iframe").remove()
  return [...$.root().text()].map(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c).join("").replace(/\s+/g, " ").trim().slice(0, limit)
}
function officialURL(value: unknown, base = "https://www.mofcom.gov.cn/"): string | undefined {
  if (typeof value !== "string") return
  try {
    const u = new URL(value, base)
    const host = u.hostname
    const allowed = host === "www.gov.cn" || officialDomains.slice(1).some(d => host === d || host.endsWith(`.${d}`))
    if (!allowed || !/^https?:$/.test(u.protocol) || u.username || u.password || u.port || !/\.s?html?$/i.test(u.pathname)) return
    return `https://${host}${u.pathname}`
  } catch {}
}
function date(value: unknown, now: number): number | undefined {
  if (typeof value !== "string") return
  const match = /^(\d{4})[-.](\d{2})[-.](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value.trim())
  if (!match) return
  const [y, m, d, h, min, s] = match.slice(1).map(n => Number(n || 0))
  const local = Date.UTC(y, m - 1, d, h, min, s)
  const check = new Date(local)
  const time = local - 8 * 3600000
  if (check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d && h < 24 && min < 60 && s < 60 && time > 0 && time <= now + 300000) return time
}
export function parsePolicyLibrary(data: unknown, now = Date.now()): NewsItem[] {
  const response = data as { code?: number, searchVO?: { catMap?: { bumenfile?: { listVO?: Record<string, unknown>[] } } } }
  const rows = response?.searchVO?.catMap?.bumenfile?.listVO
  if (response?.code !== 200 || !Array.isArray(rows)) throw new Error("官方政策文件库暂不可用")
  return rows.flatMap((row) => {
    const title = text(row.title)
    const publisher = text(row.puborg, 160)
    const summary = text(row.summary, 220)
    const url = officialURL(row.url)
    const pubDate = date(row.pubtimeStr, now)
    if (!url || !title || !pubDate || !departments.test(publisher) || !relevant.test(title + summary)) return []
    return [{ id: url, title, url, pubDate, extra: { publisher, hover: summary, datePrecision: "day" as const, info: "中国政府网政策文件库" } }]
  })
}
export function parsePolicyArticle(html: string, rawURL: string, now = Date.now()): NewsItem | undefined {
  const url = officialURL(rawURL)
  if (!url || !["www.mofcom.gov.cn", "dzsws.mofcom.gov.cn"].includes(new URL(url).hostname)) return
  const $ = load(html)
  const title = text($("meta[name=ArticleTitle]").attr("content"))
  const pubDate = date($("meta[name=PubDate]").attr("content"), now)
  const paragraphs = $(".art-con p").toArray().map(p => text($(p).html(), 500)).filter(Boolean)
  const matches = paragraphs.filter(p => relevant.test(p))
  if (!title || !pubDate || !matches.length) return
  return { id: url, title, url, pubDate, extra: { publisher: "商务部", hover: matches.join(" ").slice(0, 240) } }
}
type PolicyFetch = (url: string, json?: boolean) => Promise<unknown>
export async function loadPolicyNews(fetcher: PolicyFetch, now = Date.now()): Promise<NewsItem[]> {
  const tasks = ["跨境电商", "海外仓"].map(async (q) => {
    const query = new URLSearchParams({ t: "zhengcelibrary", q, searchfield: "title", sort: "pubtime", p: "1", n: "40", type: "gwyzcwjk" })
    return parsePolicyLibrary(await fetcher(`https://sousuo.www.gov.cn/search-gov/data?${query}`, true), now)
  })
  tasks.push((async () => {
    const $ = load(String(await fetcher("https://www.mofcom.gov.cn/")))
    const links = [...new Set($("a").toArray().flatMap((a) => {
      const url = officialURL($(a).attr("href"))
      return url && new URL(url).hostname === "www.mofcom.gov.cn" && /\/(?:xwfb|syxwfb)\/.*\/art_/.test(new URL(url).pathname) && /跨境|电子商务|电商|海外仓/.test($(a).text()) ? [url] : []
    }))].slice(0, 6)
    const results = await Promise.allSettled(links.map(async url => parsePolicyArticle(String(await fetcher(url)), url, now)))
    return results.flatMap(r => r.status === "fulfilled" && r.value ? [r.value] : [])
  })())
  const results = await Promise.allSettled(tasks)
  const rows = results.flatMap(r => r.status === "fulfilled" ? r.value : [])
  const unique = [...new Map(rows.map(item => [item.url, item])).values()]
  if (!unique.length) throw new Error("跨境政策来源暂不可用，请稍后重试")
  return unique.sort((a, b) => Number(b.pubDate) - Number(a.pubDate)).slice(0, 30)
}
