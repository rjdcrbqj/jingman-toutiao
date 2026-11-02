import { describe, expect, it, vi } from "vitest"
import { convertCurrency } from "../shared/exchange"
import { cachedExchange, parseBankQuotes, parseReferenceRates } from "../server/exchange"

const headers = "<tr><th>货币名称</th><th>现汇买入价</th><th>现钞买入价</th><th>现汇卖出价</th><th>现钞卖出价</th><th>中行折算价</th><th>发布日期</th><th>发布时间</th></tr>"
const row = (name: string, values: string[]) => `<tr>${[name, ...values, "2026/11/02 16:39:13", "16:39:13"].map(v => `<td>${v}</td>`).join("")}</tr>`
const html = `<table>${headers}${row("美元", ["663.43", "663.43", "666.22", "666.22", "671.46"])}${row("日元", ["4.1969", "4.1969", "4.2293", "4.2293", "4.2424"])}${row("文莱元", ["", "478.21", "", "561.37", "520.49"])}</table>`
describe("exchange calculations and bank parsing", () => {
  it("keeps bank's 100-unit quotes, precise JPY and missing values", () => {
    const result = parseBankQuotes(html)
    expect(result).toHaveLength(3)
    expect(result[0].exchangeBuy).toBe(663.43)
    expect(result[0].publishedAt).toBe("2026-11-02T16:39:13+08:00")
    expect(result[1].exchangeBuy).toBe(4.1969)
    expect(result[2].exchangeBuy).toBeNull()
    expect(result[2].cashBuy).toBe(478.21)
  })
  it("rejects error pages instead of presenting an empty table as success", () => {
    expect(() => parseBankQuotes("<html>Access denied</html>")).toThrow()
  })
  const rates = { CNY: 1, USD: 0.125, JPY: 20, EUR: 0.1 }
  it.each([[100, "USD", "CNY", 800], [800, "CNY", "USD", 100], [100, "JPY", "CNY", 5], [1, "USD", "EUR", 0.8], [100, "CNY", "CNY", 100], [0, "USD", "CNY", 0]])("converts %i %s to %s", (amount, from, to, expected) => {
    expect(convertCurrency(amount, from, to, rates)).toBeCloseTo(expected)
  })
  it("rejects missing currencies, bad rates, negative and nonfinite amounts", () => {
    expect(convertCurrency(100, "BOGUS", "CNY", rates)).toBeNull()
    for (const amount of [-1, Infinity, Number.NaN]) expect(convertCurrency(amount, "USD", "CNY", rates)).toBeNull()
    expect(convertCurrency(100, "USD", "CNY", { CNY: 1, USD: 0 })).toBeNull()
  })
  it("validates the base and provider date before using reference data", () => {
    const response = { result: "success", base_code: "CNY", rates, time_last_update_unix: 1793577600, time_next_update_unix: 1793664000 }
    expect(parseReferenceRates(response).rates.USD).toBe(0.125)
    expect(() => parseReferenceRates({ ...response, base_code: "USD" })).toThrow()
    expect(() => parseReferenceRates({ ...response, time_last_update_unix: undefined })).toThrow()
    expect(() => parseReferenceRates({ ...response, rates: { ...rates, CNY: 7 } })).toThrow()
  })
})

describe("exchange cache failure behavior", () => {
  const previous = { data: ["old"], fetchedAt: 10000, stale: false }
  const now = 20000
  it("uses a fresh cache without requesting upstream", async () => {
    const fetch = vi.fn()
    expect(await cachedExchange({ read: async () => previous, write: vi.fn(), fetch, now, ttl: 30000 })).toEqual(previous)
    expect(fetch).not.toHaveBeenCalled()
  })
  it("returns explicitly stale data with original timestamp on network failure", async () => {
    expect(await cachedExchange({ read: async () => previous, write: vi.fn(), fetch: async () => {
      throw new Error("timeout")
    }, now, ttl: 1000 })).toEqual({ ...previous, stale: true })
  })
  it("does not fail a good live response when persistence fails", async () => {
    expect(await cachedExchange({ read: async () => {
      throw new Error("storage unavailable")
    }, write: async () => {
      throw new Error("storage unavailable")
    }, fetch: async () => ["new"], now, ttl: 1000 })).toEqual({ data: ["new"], fetchedAt: now, stale: false })
  })
  it("does not serve a week-old snapshot if source is unavailable", async () => {
    await expect(cachedExchange({ read: async () => previous, write: vi.fn(), fetch: async () => {
      throw new Error("timeout")
    }, now: now + 8 * 86400000, ttl: 1000 })).rejects.toThrow("timeout")
  })
})
