import type { NewsItem } from "@shared/types"
import * as cheerio from "cheerio"

export function parseAmz123Items(html: string): NewsItem[] {
  const $ = cheerio.load(html)
  const dates = new Map<string, number>()
  // Nuxt's public payload stores scalar values by array index. Read only
  // article IDs and publication times; DOM links define the actual news list.
  try {
    const payload: unknown = JSON.parse($("#__NUXT_DATA__").text())
    if (Array.isArray(payload)) {
      for (const record of payload) {
        if (!record || typeof record !== "object" || Array.isArray(record)) continue
        const id = Number.isInteger(record.id) ? payload[record.id] : undefined
        const published = Number.isInteger(record.published_at) ? payload[record.published_at] : undefined
        if (typeof id === "string" && typeof published === "number" && Number.isFinite(published) && published > 0) {
          dates.set(id, published * 1000)
        }
      }
    }
  } catch {}

  const seen = new Set<string>()
  const items: NewsItem[] = []
  $("main a.kx-item-title").each((_, element) => {
    const anchor = $(element)
    const href = anchor.attr("href")
    const title = anchor.text().replace(/\s+/g, " ").trim()
    if (!href || !title) return
    let url: URL
    try {
      url = new URL(href, "https://www.amz123.com")
    } catch {
      return
    }
    const id = /^\/kx\/([\w-]+)\/?$/.exec(url.pathname)?.[1]
    if (url.origin !== "https://www.amz123.com" || !id || seen.has(id)) return
    seen.add(id)
    items.push({ id, title, url: `https://www.amz123.com/kx/${id}`, ...(dates.has(id) ? { pubDate: dates.get(id) } : {}) })
  })
  if (!items.length) throw new Error("AMZ123 跨境快讯未返回有效条目")
  return items
}
