import { describe, expect, it } from "vitest"
import { isSelectedTask, parseIntelligence, sortIntelligence, validateCount, validateProfile } from "../shared/intelligence"

it("validates an unrestricted positive count and sorts Shanghai days before importance", () => {
  expect(validateCount(undefined)).toBe(6)
  expect(validateCount(100)).toBe(100)
  for (const count of [0, -1, 1.5, "3", null]) expect(() => validateCount(count)).toThrow()
  const base = { title: "资讯", url: "https://example.com", source: "来源", summary: "要点", relevance: "影响", action: "核实" }
  const rows = [
    { ...base, id: "missing", date: "", importance: "high" as const },
    { ...base, id: "older", date: "2026-10-27T12:00:00Z", importance: "high" as const },
    { ...base, id: "low", date: "2026-10-28T14:00:00Z", importance: "low" as const },
    { ...base, id: "high", date: "2026-10-27T17:00:00Z", importance: "high" as const },
  ]
  expect(sortIntelligence(rows).map(x => x.id)).toEqual(["high", "low", "older", "missing"])
  expect(rows[0].id).toBe("missing")
  const sources = Array.from({ length: 10 }, (_, i) => ({ ...base, id: String(i), date: "2026-10-28" }))
  expect(parseIntelligence(JSON.stringify({ items: sources }), sources, 10)).toHaveLength(10)
})

describe("intelligence report validation", () => {
  it("rejects observed unsupported assertions and premature inventory advice", () => {
    const rows = [{ id: "1", title: "退货窗口延长", url: "https://example.com/a", source: "资讯", date: "" }]
    const item = { id: "1", summary: "标题未说明适用日期", relevance: "若你的订单适用，需核对退货期限", action: "核对后台公告的站点和订单日期" }
    expect(parseIntelligence(JSON.stringify({ items: [item] }), rows)).toHaveLength(1)
    expect(() => parseIntelligence(JSON.stringify({ items: [{ ...item, summary: "日期尚未公布" }] }), rows)).toThrow()
    expect(() => parseIntelligence(JSON.stringify({ items: [{ ...item, action: "提前规划库存缓冲" }] }), rows)).toThrow()
  })
  it("rejects priority labels masquerading as business relevance", () => {
    const rows = [{ id: "1", title: "退货窗口延长", url: "https://example.com/a", source: "资讯", date: "" }]
    for (const relevance of ["高", "中", "低", "高相关", "重要"]) {
      expect(() => parseIntelligence(JSON.stringify({ items: [{ id: "1", summary: "标题称退货期限变化，站点待核实", action: "核对后台公告的站点和订单日期", relevance }] }), rows)).toThrow()
    }
  })
  it("only includes explicitly selected tasks and preserves completed tasks", () => {
    expect(isSelectedTask(undefined)).toBe(false)
    expect(isSelectedTask("skip")).toBe(false)
    expect(isSelectedTask("todo")).toBe(true)
    expect(isSelectedTask("done")).toBe(true)
  })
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
