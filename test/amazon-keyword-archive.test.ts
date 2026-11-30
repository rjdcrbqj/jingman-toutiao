import { describe, expect, it } from "vitest"
import { weeklyKeywordRanges } from "../shared/amazon-keywords"
import { verifyWeeklyKeywordPages } from "../server/amazon-keyword-archive"

const updated = "2026-11-27 00:42:28"
function pages() {
  return weeklyKeywordRanges.flatMap(([start, end]) => Array.from({ length: (end - start + 1) / 200 }, (_, page) => ({
    firstRank: start + page * 200,
    updated,
    rows: Array.from({ length: 200 }, (_, i) => ({ rank: start + page * 200 + i, term: start === 1 ? "travel" : "excluded", translation: "示例", previousRank: null })),
  })))
}

describe("complete AMZ123 weekly archive", () => {
  it("verifies 26,800 ranks and calculates the digest from the first 9,600", () => {
    const archive = verifyWeeklyKeywordPages(pages().reverse())
    expect(archive.rows).toHaveLength(26800)
    expect(archive.words).toEqual([{ word: "travel", count: 9600 }])
    expect(archive.rows.at(-1)?.rank).toBe(58600)
  })

  it("rejects mixed weeks, rank gaps and missing translations", () => {
    const mixed = pages()
    mixed[20].updated = "2026-11-20 00:42:28"
    expect(() => verifyWeeklyKeywordPages(mixed)).toThrow()
    const gap = pages()
    gap[5].rows[2].rank++
    expect(() => verifyWeeklyKeywordPages(gap)).toThrow()
    const untranslated = pages()
    untranslated[0].rows[0].translation = ""
    expect(() => verifyWeeklyKeywordPages(untranslated)).toThrow()
  })
})
