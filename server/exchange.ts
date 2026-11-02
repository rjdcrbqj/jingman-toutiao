import { load } from "cheerio"
import type { BankQuote, ExchangeSnapshot, ReferenceRates } from "@shared/exchange"
import { bankSource } from "@shared/exchange"

function positive(value: string) {
  const text = value.trim().replace(/,/g, "")
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null
  const number = Number(text)
  return Number.isFinite(number) && number > 0 ? number : null
}

export function parseBankQuotes(html: string): BankQuote[] {
  const $ = load(html)
  const rows: BankQuote[] = []
  const seen = new Set<string>()
  $("table").filter((_, table) => {
    const text = $(table).find("th").text()
    return text.includes("现汇买入价") && text.includes("中行折算价")
  }).find("tr").each((_, tr) => {
    const cells = $(tr).children("td").map((_, td) => $(td).text().trim()).get()
    if (cells.length !== 8) return
    const [name, exchangeBuy, cashBuy, exchangeSell, cashSell, conversion, date, time] = cells
    if (!name || seen.has(name) || !/^\d{4}[/-]\d{2}[/-]\d{2}/.test(date) || !/^\d{2}:\d{2}:\d{2}$/.test(time)) return
    const publishedAt = `${date.slice(0, 10).replace(/\//g, "-")}T${time}+08:00`
    if (!Number.isFinite(Date.parse(publishedAt))) return
    const values = [exchangeBuy, cashBuy, exchangeSell, cashSell, conversion].map(positive)
    if (values.every(v => v === null)) return
    seen.add(name)
    rows.push({ name, exchangeBuy: values[0], cashBuy: values[1], exchangeSell: values[2], cashSell: values[3], conversion: values[4], publishedAt })
  })
  if (!rows.some(r => r.name === "美元") || !rows.some(r => r.name === "日元")) throw new Error("银行牌价格式变化")
  return rows
}

export function parseReferenceRates(input: unknown): ReferenceRates {
  const value = input as Record<string, unknown> | null
  if (!value || value.result !== "success" || value.base_code !== "CNY" || !value.rates || typeof value.rates !== "object") throw new Error("参考汇率格式错误")
  const rates: Record<string, number> = {}
  for (const [code, rate] of Object.entries(value.rates)) {
    if (/^[A-Z]{3}$/.test(code) && typeof rate === "number" && Number.isFinite(rate) && rate > 0) rates[code] = rate
  }
  if (rates.CNY !== 1 || !rates.USD || !rates.JPY) throw new Error("参考汇率不完整")
  const updated = Number(value.time_last_update_unix) * 1000
  const next = Number(value.time_next_update_unix) * 1000
  if (!Number.isFinite(updated) || updated <= 0 || !Number.isFinite(next) || next <= updated) throw new Error("参考汇率缺少更新时间")
  return { rates, publishedAt: new Date(updated).toISOString(), nextUpdateAt: new Date(next).toISOString() }
}

export async function fetchBankQuotes() {
  const response = await fetch(bankSource, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0" } })
  if (!response.ok) throw new Error("银行来源暂不可用")
  return parseBankQuotes(await response.text())
}

export async function fetchReferenceRates() {
  const response = await fetch("https://open.er-api.com/v6/latest/CNY", { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error("参考汇率来源暂不可用")
  return parseReferenceRates(await response.json())
}

export async function cachedExchange<T>(options: {
  read: () => Promise<ExchangeSnapshot<T> | undefined>
  write: (value: ExchangeSnapshot<T>) => Promise<void>
  fetch: () => Promise<T>
  ttl: number
  now?: number
}): Promise<ExchangeSnapshot<T>> {
  const now = options.now ?? Date.now()
  const previous = await options.read().catch(() => undefined)
  const age = previous ? now - previous.fetchedAt : Infinity
  if (previous && age >= 0 && age < options.ttl) return { ...previous, stale: false }
  try {
    const value = { data: await options.fetch(), fetchedAt: now, stale: false }
    await options.write(value).catch(() => {})
    return value
  } catch (error) {
    if (previous && age >= 0 && age < 7 * 86400000) return { ...previous, stale: true }
    throw error
  }
}
