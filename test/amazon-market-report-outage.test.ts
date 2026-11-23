import { describe, expect, it } from "vitest"
import { connectSorftime, fetchMarketEvidence, sorftimeErrorDetails } from "../server/amazon-market-research"
import { staleMarketReport } from "../shared/amazon-market-report"

describe("sorftime quota handling", () => {
  it("distinguishes the actual quota error in a successful MCP transport response", async () => {
    const request: typeof fetch = async (input, init) => {
      const endpoint = new URL(String(input))
      expect(endpoint.origin + endpoint.pathname).toBe("https://mcp.sorftime.com/amazon")
      expect(endpoint.searchParams.get("key")).toBe("mock")
      expect(new Headers(init?.headers).has("Authorization")).toBe(false)
      const { id, method } = JSON.parse(String(init?.body))
      if (method === "initialize") return Response.json({ id, result: { protocolVersion: "2025-03-26" } })
      if (method === "notifications/initialized") return new Response(null, { status: 202 })
      return Response.json({ id, result: { isError: true, content: [{ type: "text", text: "MCP使用次数已达到上限，请升级您的套餐" }] } })
    }
    const call = await connectSorftime("mock", new AbortController().signal, request)
    const error = await call("category_report", { node_id: "3731671" }).catch(value => value)
    expect(sorftimeErrorDetails(error)).toMatchObject({ stage: "category_report", reason: "quota" })
  })

  it("labels the original generation day in the preview and Markdown export", () => {
    const original = { markdown: "# 报告\n\n内容", generatedDay: "2026-11-20", analysisAvailable: true }
    const fallback = staleMarketReport(original)
    expect(fallback.generatedDay).toBe(original.generatedDay)
    expect(fallback.notice).toContain("2026-11-20")
    expect(fallback.markdown).toContain(fallback.notice)
    expect(original.markdown).toBe("# 报告\n\n内容")
  })

  it("sends both required date fields as empty strings for the current top 100", async () => {
    const request: typeof fetch = async (_input, init) => {
      const { id, method, params } = JSON.parse(String(init?.body))
      if (method === "initialize") return Response.json({ id, result: { protocolVersion: "2025-03-26" } })
      if (method === "notifications/initialized") return new Response(null, { status: 202 })
      let data: unknown = params.name === "category_report" ? { node_id: "3731671" } : []
      if (params.name === "category_products") {
        expect(params.arguments).toEqual({ amz_site: "US", node_id: "3731671", query_start: "", query_date: "" })
        data = [{ asin: "B09NHVSLV4" }]
      }
      return Response.json({ id, result: { content: [{ type: "text", text: JSON.stringify({ data }) }] } })
    }
    const result = await fetchMarketEvidence({ node: "3731671", path: "Bath Linen Sets" }, "mock", request)
    expect(result.products).toEqual([{ asin: "B09NHVSLV4" }])
  })
})
