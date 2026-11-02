import * as cheerio from "cheerio"
import type { IntelligenceSource } from "@shared/intelligence"

const hosts = new Set(["www.amz123.com", "amz123.com", "www.dny123.com", "www.cifnews.com", "www.ikjzd.com", "www.marketplacepulse.com", "www.gov.cn", "www.mofcom.gov.cn"])
export function extractIntelligenceText(html: string): string {
  const $ = cheerio.load(html)
  $("script,style,nav,header,footer,aside,form").remove()
  const article = $("#write, article, .article-content, .article_content, #articleContent, .TRS_Editor, #UCAP-CONTENT").first()
  return article.text().replace(/\s+/g, " ").trim().slice(0, 6000)
}

export async function enrichIntelligenceSource(source: IntelligenceSource): Promise<IntelligenceSource> {
  try {
    const url = new URL(source.url)
    if (url.protocol !== "https:" || !hosts.has(url.hostname) || url.port || url.username || url.password) return source
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6000), headers: { Accept: "text/html" } })
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html") || !response.body) return source
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let html = ""
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 512000) return source
        html += decoder.decode(value, { stream: true })
      }
    } finally {
      await reader.cancel()
    }
    const excerpt = extractIntelligenceText(html)
    return excerpt.length >= 150 ? { ...source, excerpt, evidence: "excerpt" } : source
  } catch {
    return source
  }
}
