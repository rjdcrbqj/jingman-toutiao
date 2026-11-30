import * as cheerio from "cheerio"
import { amazonKeywordLimit, amazonKeywordSource } from "@shared/amazon-keywords"
import type { AmazonKeywordSnapshot } from "@shared/amazon-keywords"

const stopWords = new Set("a an and are as at be by de del en for from in is la las los of on or para the to vs with without y".split(" "))

export function parseKeywordPage(html: string) {
  const $ = cheerio.load(html)
  const updated = $("body").text().match(/更新时间\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/)?.[1]
  if (!updated) throw new Error("AMZ123 update time missing")
  const rows = $(".table-body-item").toArray().flatMap((item) => {
    const term = $(item).find(".table-body-item-words-word").text().trim()
    const ranks = $(item).find(".table-body-item-rank").children("span")
    const rank = Number(ranks.eq(0).text().trim().replaceAll(",", ""))
    const previous = Number(ranks.eq(1).text().trim().replaceAll(",", ""))
    if (!term || !Number.isSafeInteger(rank) || rank < 1 || rank > amazonKeywordLimit) return []
    return [{ term, rank, previousRank: Number.isSafeInteger(previous) && previous > 0 ? previous : null }]
  })
  return { updated, rows }
}

export function summarizeKeywordPages(pages: ReturnType<typeof parseKeywordPage>[]): AmazonKeywordSnapshot {
  const updated = pages[0]?.updated
  const rows = pages.flatMap(page => page.rows).sort((a, b) => a.rank - b.rank)
  if (!updated || pages.some(page => page.updated !== updated) || rows.length !== amazonKeywordLimit || rows.some((row, index) => row.rank !== index + 1))
    throw new Error("AMZ123 weekly ranks incomplete or inconsistent")

  const counts = new Map<string, number>()
  for (const { term } of rows) {
    const tokens = term.normalize("NFKC").toLowerCase().match(/\p{Script=Latin}{2,}/gu) ?? []
    for (const word of new Set(tokens)) {
      if (!stopWords.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }
  const words = [...counts].filter(([, count]) => count > 1).sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, "en")).slice(0, 5).map(([word, count]) => ({ word, count }))
  return { updated, rows, words }
}

export async function fetchAmazonKeywords(request = fetch) {
  const pages = await Promise.all([1, 2, 3, 4, 5].map(async (page) => {
    const options = {
      signal: AbortSignal.timeout(25_000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; JingmanKeywordRankings/1.0)", "Accept": "text/html" },
    }
    const response = await request(`${amazonKeywordSource}/${page}`, options)
    if (!response.ok) throw new Error(`AMZ123 ranking page ${page}: HTTP ${response.status}`)
    return parseKeywordPage(await response.text())
  }))
  return summarizeKeywordPages(pages)
}
