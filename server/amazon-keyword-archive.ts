import { keywordWordCounts, weeklyKeywordLimit, weeklyKeywordRanges } from "../shared/amazon-keywords"
import type { AmazonKeywordRank, AmazonKeywordSnapshot } from "../shared/amazon-keywords"

interface KeywordPage {
  updated: string
  firstRank: number
  rows: AmazonKeywordRank[]
}

export function verifyWeeklyKeywordPages(pages: KeywordPage[]): AmazonKeywordSnapshot {
  const expectedPages = weeklyKeywordRanges.flatMap(([start, end]) =>
    Array.from({ length: (end - start + 1) / 200 }, (_, index) => start + index * 200))
  if (!Array.isArray(pages) || pages.length !== expectedPages.length)
    throw new Error("Expected 134 AMZ123 source pages")
  const sorted = [...pages].sort((a, b) => a.firstRank - b.firstRank)
  const updated = sorted[0]?.updated
  if (!updated || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(updated) || Number.isNaN(Date.parse(`${updated.replace(" ", "T")}+08:00`)))
    throw new Error("Invalid AMZ123 source timestamp")
  for (const [index, { updated: date, firstRank, rows }] of sorted.entries()) {
    if (date !== updated || firstRank !== expectedPages[index] || !Array.isArray(rows) || rows.length !== 200
      || rows.some((row, offset) => row.rank !== firstRank + offset || typeof row.term !== "string" || !row.term.trim() || row.term.length > 300
        || typeof row.translation !== "string" || !row.translation.trim() || row.translation.length > 600
        || (row.previousRank !== null && (!Number.isSafeInteger(row.previousRank) || row.previousRank < 1)))) {
      throw new Error(`Invalid or incomplete AMZ123 page starting at ${firstRank}`)
    }
  }
  const rows = sorted.flatMap(page => page.rows)
  return { updated, rows, digestSize: weeklyKeywordLimit, words: keywordWordCounts(rows.slice(0, weeklyKeywordLimit)) }
}
