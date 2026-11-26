import * as cheerio from "cheerio"
import { initialTariffSnapshot, tariffCode, tariffProducts } from "@shared/tariffs"
import type { TariffChange, TariffMarket, TariffProduct, TariffSnapshot } from "@shared/tariffs"

const euRoot = "https://ec.europa.eu/taxation_customs/dds2/taric/"

function baseRate(value: unknown) {
  if (typeof value !== "string") throw new Error("Tariff rate missing")
  const rate = cheerio.load(value, null, false).text().replace(/\s+/g, " ").trim()
  if (/^(?:free|nil|duty free)$/i.test(rate)) return "0%"
  const percentage = /^(\d+(?:\.\d+)?)\s*%$/.exec(rate)
  if (percentage) return `${String(Number(percentage[1]))}%`
  if (!rate || rate.length > 180 || !/\d/.test(rate)) throw new Error("Tariff rate invalid")
  return rate
}

export function parseUsRate(value: unknown, code: string) {
  if (!Array.isArray(value)) throw new Error("Unexpected USITC response")
  const row = value.find(line => typeof line?.htsno === "string" && line.htsno.replaceAll(".", "") === code.replaceAll(".", ""))
  return baseRate(row?.general)
}

interface UkCommodity {
  data?: {
    attributes?: { goods_nomenclature_item_id?: string, declarable?: boolean }
    relationships?: { import_trade_summary?: { data?: { id?: string } } }
  }
  included?: { id: string, type: string, attributes?: { basic_third_country_duty?: string } }[]
}

export function parseUkRate(value: UkCommodity, code: string) {
  if (value.data?.attributes?.goods_nomenclature_item_id !== code || value.data.attributes.declarable !== true)
    throw new Error("HMRC commodity did not match")
  const summary = value.data.relationships?.import_trade_summary?.data?.id
  const entry = value.included?.find(item => item.type === "import_trade_summary" && item.id === summary)
  return baseRate(entry?.attributes?.basic_third_country_duty)
}

export function taricDetailsUrl(html: string, code: string) {
  const sources = [...html.matchAll(/<iframe\b[^>]*?\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)]
  for (const match of sources) {
    const raw = (match[1] ?? match[2]).replaceAll("&amp;", "&")
    const url = new URL(raw, euRoot)
    if (url.origin === "https://ec.europa.eu" && url.pathname === "/taxation_customs/dds2/taric/measures_details.jsp"
      && !url.username && !url.password && url.searchParams.get("Taric") === code && url.searchParams.has("Sid")) {
      return url
    }
  }
  throw new Error("TARIC detail was unavailable")
}

export function parseEuRate(html: string) {
  const $ = cheerio.load(html)
  const candidates = $(".td_measure_description").toArray().filter(cell => /^third country duty\b/i.test($(cell).text().trim()))
  if (candidates.length !== 1) throw new Error("TARIC base duty was ambiguous or missing")
  const rates = $(candidates[0]).find(".duty_rate")
  if (rates.length !== 1) throw new Error("TARIC duty expression missing")
  return baseRate(rates.text())
}

export async function fetchProductTariff(market: TariffMarket, product: TariffProduct, request = fetch) {
  const code = tariffCode(market, product)
  const signal = AbortSignal.timeout(13_000)
  async function get(url: string | URL) {
    const options: RequestInit = { signal, redirect: "manual", headers: { "User-Agent": "JingmanTariff/1.0", "Accept": market === "EU" ? "text/html" : "application/json" } }
    const result = await request(url, options).catch(() => request(url, options))
    if (!result.ok) throw new Error("Official tariff source unavailable")
    return result
  }
  if (market === "US") {
    const search = code.split(".").slice(0, 3).join(".")
    const response = await get(`https://hts.usitc.gov/reststop/search?keyword=${search}`)
    return parseUsRate(await response.json(), code)
  }
  if (market === "GB") {
    const response = await get(`https://www.trade-tariff.service.gov.uk/api/v2/commodities/${code}`)
    return parseUkRate(await response.json() as UkCommodity, code)
  }
  // A commodity's detail URL is issued by TARIC with its temporary detail identifier.
  const query = new URL("measures.jsp", euRoot)
  query.search = new URLSearchParams({ Lang: "en", Taric: code }).toString()
  const index = await get(query)
  const details = await get(taricDetailsUrl(await index.text(), code))
  return parseEuRate(await details.text())
}

export function mergeTariffRates(market: TariffMarket, previous: TariffSnapshot | undefined, rates: Partial<Record<TariffProduct["id"], string>>, now: number): TariffSnapshot {
  const archive = initialTariffSnapshot(market).rows
  const detected: TariffChange[] = []
  const rows = tariffProducts.map(({ id }) => {
    const prior = previous?.rows.find(item => item.id === id && item.rate) ?? archive.find(item => item.id === id)!
    const current = rates[id]
    if (!current) return { ...prior, stale: true }
    if (previous && prior.rate && current !== prior.rate) detected.push({ product: id, previous: prior.rate, current, detectedAt: now })
    return { id, rate: current, checkedAt: now, stale: false }
  })
  return { market, attemptedAt: now, rows, changes: [...detected, ...(previous?.changes ?? [])].slice(0, 100) }
}
