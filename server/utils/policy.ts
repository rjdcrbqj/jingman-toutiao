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
function libraryCandidates(data: unknown, now: number): NewsItem[] {
  const response = data as { code?: number, searchVO?: { catMap?: { bumenfile?: { listVO?: Record<string, unknown>[] } } } }
  const rows = response?.searchVO?.catMap?.bumenfile?.listVO
  if (response?.code !== 200 || !Array.isArray(rows)) throw new Error("官方政策文件库暂不可用")
  return rows.flatMap((row) => {
    const title = text(row.title)
    const publisher = text(row.puborg, 160)
    const summary = text(row.summary, 4000)
    const url = officialURL(row.url)
    const pubDate = date(row.pubtimeStr, now)
    if (!url || !title || !pubDate || !departments.test(publisher)) return []
    return [{ id: url, title, url, pubDate, extra: { publisher, hover: summary, datePrecision: "day" as const, info: "中国政府网政策文件库" } }]
  })
}
function excerpt(summary: string): string {
  const start = Math.max(0, summary.search(relevant) - 50)
  return `${start ? "…" : ""}${summary.slice(start, start + 240)}`
}
export function parsePolicyLibrary(data: unknown, now = Date.now()): NewsItem[] {
  return libraryCandidates(data, now).filter(item => relevant.test(item.title + item.extra?.hover)).map(item => ({ ...item, extra: { ...item.extra, hover: excerpt(item.extra?.hover || "") } }))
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
  const candidates = new Map<string, NewsItem>()
  const tasks = ["跨境电商", "海外仓"].map(async (q) => {
    const query = new URLSearchParams({ t: "zhengcelibrary", q, searchfield: "all", sort: "pubtime", p: "1", n: "100", type: "gwyzcwjk" })
    const data = await fetcher(`https://sousuo.www.gov.cn/search-gov/data?${query}`, true)
    for (const item of libraryCandidates(data, now)) candidates.set(item.url, item)
    return parsePolicyLibrary(data, now)
  })
  tasks.push((async () => {
    // The bureau news list is injected by this public CMS endpoint, absent from the initial HTML.
    const params = new URLSearchParams({ parseType: "bulidstatic", webId: "8f43c7ad3afc411fb56f281724b73708", tplSetId: "52551ea0e2c14bca8c84792f7aa37ead", pageType: "column", tagId: "分页列表", editType: "null", pageId: "07abc5c54eee4b7181be2b5be6a1a57f" })
    const bureauList = `https://www.mofcom.gov.cn/api-gateway/jpaas-publish-server/front/page/build/unit?${params}`
    const lists = await Promise.allSettled(["https://www.mofcom.gov.cn/", bureauList, "https://dzsws.mofcom.gov.cn/gzdt/index.html"].map(async (base) => {
      const data = await fetcher(base, base === bureauList)
      const raw = base === bureauList ? (data as { data?: { html?: unknown } })?.data?.html : data
      if (typeof raw !== "string") return []
      const $ = load(raw.replace(/\\(["'\\/])/g, "$1").replace(/\\[nrt]/g, " "))
      return $("a").toArray().flatMap((a) => {
        const url = officialURL($(a).attr("href"), base)
        return url && ["www.mofcom.gov.cn", "dzsws.mofcom.gov.cn"].includes(new URL(url).hostname) && /\/(?:xwfb|syxwfb|gzdt)\/.*\/art_/.test(new URL(url).pathname) && /跨境|电子商务|电商|海外仓/.test($(a).text()) ? [url] : []
      })
    }))
    const links = [...new Set(lists.flatMap(r => r.status === "fulfilled" ? r.value : []))].slice(0, 12)
    const results = await Promise.allSettled(links.map(async url => parsePolicyArticle(String(await fetcher(url)), url, now)))
    return results.flatMap(r => r.status === "fulfilled" && r.value ? [r.value] : [])
  })())
  const results = await Promise.allSettled(tasks)
  const rows = results.flatMap(r => r.status === "fulfilled" ? r.value : [])
  const confirmed = new Set(rows.map(item => item.url))
  const yearStart = Date.UTC(new Date(now).getUTCFullYear(), 0, 1) - 8 * 3600000
  const pending = [...candidates.values()].filter(item => !confirmed.has(item.url) && Number(item.pubDate) >= yearStart).sort((a, b) => Number(b.pubDate) - Number(a.pubDate)).slice(0, 12)
  // Full-text search can return a general policy whose short search snippet misses the relevant paragraph.
  const details = await Promise.allSettled(pending.map(async (item) => {
    const $ = load(String(await fetcher(item.url)))
    const content = $(".pages_content,#UCAP-CONTENT,.TRS_Editor,.art-con").first()
    const body = text(content.html(), 100000)
    if (!relevant.test(body)) return
    return { ...item, extra: { ...item.extra, hover: excerpt(body) } }
  }))
  rows.push(...details.flatMap(r => r.status === "fulfilled" && r.value ? [r.value] : []))
  const unique = [...new Map(rows.map(item => [item.url, item])).values()]
  if (!unique.length) throw new Error("跨境政策来源暂不可用，请稍后重试")
  return unique.sort((a, b) => Number(b.pubDate) - Number(a.pubDate)).slice(0, 30)
}
