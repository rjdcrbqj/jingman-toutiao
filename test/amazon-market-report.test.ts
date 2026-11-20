import { describe, expect, it } from "vitest"
import { categoryNodes, renderMarketReport } from "../shared/amazon-market-report"

describe("amazon category report", () => {
  it("keeps separate Amazon node IDs for identical paths", () => {
    const path = "Home & Kitchen → Bath → Bath Linen Sets"
    expect(categoryNodes({ columns: ["完整类目路径", "类目ID"], rows: [[path, 123], [path, 456], [path, 123], ["Home & Kitchen → Bath", 9]] })).toEqual([
      { path, node: "123" },
      { path, node: "456" },
    ])
  })

  it("distinguishes unavailable values from zero and preserves the source scope", () => {
    const result = renderMarketReport({
      category: { path: "Home & Kitchen → Bath → Bath Linen Sets", node: "3731671" },
      snapshotDay: "2026-11-20",
      generatedDay: "2026-11-20",
      sources: [],
      stats: { top100_monthly_sales_volume: -1, top100_monthly_sales_amount: 10000, return_rate: 0 },
      products: [{ asin: "B09NHVSLV4", price: 25, monthly_sales_volume: 20 }],
      trend: ["2026-10=120", "2026-11=45"],
      keywords: [],
      reviews: [],
    })
    expect(result).toContain("Top 100 样本估算")
    expect(result).toContain("| 月销量 | — |")
    expect(result).toContain("| 平均退货率 | 0% |")
    expect(result).toContain("当月，可能未完结")
    expect(result).toContain("https://www.amazon.com/dp/B09NHVSLV4")
    expect(result).toContain("合规与进入门槛")
  })
})
