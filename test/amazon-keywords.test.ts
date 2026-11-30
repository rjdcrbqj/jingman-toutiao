import { describe, expect, it } from "vitest"
import { parseKeywordPage, summarizeKeywordPages } from "../server/amazon-keywords"

describe("aMZ123 weekly keywords", () => {
  it("reads current and prior ranks from separate fields", () => {
    const html = "<p>更新时间 2026-11-27 00:42:28</p><div class=\"table-body-item\"><a class=\"table-body-item-words-word\">lip liner</a><div class=\"table-body-item-rank\"><span>801</span><span>630</span><div><span>171</span></div></div></div>"
    expect(parseKeywordPage(html)).toEqual({ updated: "2026-11-27 00:42:28", rows: [{ term: "lip liner", rank: 801, previousRank: 630 }] })
  })

  it("counts a token once per search term and rejects incomplete or mixed weeks", () => {
    const updated = "2026-11-27 00:42:28"
    const rows = Array.from({ length: 1000 }, (_, i) => ({ rank: i + 1, previousRank: null, term: i < 2 ? "Travel TRAVEL for" : "for" }))
    expect(summarizeKeywordPages([{ updated, rows }]).words).toEqual([{ word: "travel", count: 2 }])
    expect(() => summarizeKeywordPages([{ updated, rows: rows.slice(1) }])).toThrow()
    expect(() => summarizeKeywordPages([{ updated, rows: rows.slice(0, 500) }, { updated: "2026-11-20 00:00:00", rows: rows.slice(500) }])).toThrow()
  })
})
