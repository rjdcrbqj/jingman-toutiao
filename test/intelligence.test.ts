import { describe, expect, it } from "vitest"
import { parseIntelligence, validateProfile } from "../shared/intelligence"

describe("intelligence report validation", () => {
  it("limits profile inputs and rejects invalid content", () => {
    expect(validateProfile({ platforms: ["亚马逊"], countries: ["美国"], products: "家居", topics: "政策" })).toEqual({ platforms: ["亚马逊"], countries: ["美国"], products: "家居", topics: "政策" })
    expect(() => validateProfile({ platforms: [], countries: [], products: "x".repeat(501), topics: "" })).toThrow()
  })
  it("accepts only report items referencing supplied sources", () => {
    const rows = [{ id: "1", title: "政策更新", url: "https://example.com/a", source: "政策发布", date: "2026-10-28" }]
    expect(parseIntelligence(JSON.stringify({ items: [{ id: "1", summary: "政策更新", action: "查看原文", relevance: "可能有关" }, { id: "fake", summary: "虚构", action: "操作", relevance: "有关" }] }), rows)).toEqual([{ ...rows[0], summary: "政策更新", action: "查看原文", relevance: "可能有关" }])
  })
  it("rejects invented citations and malformed reports but allows a genuinely empty result", () => {
    const rows = [{ id: "1", title: "标题", url: "https://example.com/a", source: "政策", date: "" }]
    expect(() => parseIntelligence(JSON.stringify({ items: [{ id: "other", summary: "x", action: "x", relevance: "x" }] }), rows)).toThrow()
    expect(() => parseIntelligence("not json", rows)).toThrow()
    expect(parseIntelligence(JSON.stringify({ items: [] }), rows)).toEqual([])
  })
})
