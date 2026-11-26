import * as cheerio from "cheerio"
import { initialTariffSnapshot, tariffCode, tariffProducts } from "@shared/tariffs"
import type { TariffChange, TariffMarket, TariffMeasure, TariffProduct, TariffReading, TariffSnapshot } from "@shared/tariffs"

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

function usGeneralRate(value: unknown, code: string): unknown {
  if (!Array.isArray(value)) throw new Error("Unexpected USITC response")
  const row = value.find(line => typeof line?.htsno === "string" && line.htsno.replaceAll(".", "") === code.replaceAll(".", ""))
  return row?.general
}

export function parseUsRate(value: unknown, code: string) {
  return baseRate(usGeneralRate(value, code))
}

interface UkReference {
  id: string
}
type UkRelationships = Record<string, { data?: UkReference | UkReference[] | null }>

interface UkCommodity {
  data?: {
    attributes?: { goods_nomenclature_item_id?: string, declarable?: boolean }
    relationships?: UkRelationships
  }
  included?: { id: string, type: string, attributes?: Record<string, unknown>, relationships?: UkRelationships }[]
}

function ukRef(relationships: UkRelationships | undefined, name: string) {
  const value = relationships?.[name]?.data
  return value && !Array.isArray(value) ? value.id : undefined
}

export function parseUkRate(value: UkCommodity, code: string) {
  if (value.data?.attributes?.goods_nomenclature_item_id !== code || value.data.attributes.declarable !== true)
    throw new Error("HMRC commodity did not match")
  const summary = ukRef(value.data.relationships, "import_trade_summary")
  const entry = value.included?.find(item => item.type === "import_trade_summary" && item.id === summary)
  return baseRate(entry?.attributes?.basic_third_country_duty)
}

export function parseUkMeasures(value: UkCommodity): TariffMeasure[] {
  const references = value.data?.relationships?.import_measures?.data
  if (!Array.isArray(references) || !value.included) throw new Error("HMRC import measures missing")
  const included = new Map(value.included.map(item => [`${item.type}:${item.id}`, item]))
  return references.flatMap(({ id }) => {
    const item = included.get(`measure:${id}`)
    const rel = item?.relationships
    const type = included.get(`measure_type:${ukRef(rel, "measure_type")}`)
    if (!item || !type) throw new Error("HMRC measure reference missing")
    const { description, measure_type_series_description } = type.attributes ?? {}
    if (typeof description !== "string") throw new Error("HMRC measure description missing")
    const kind = item.attributes?.vat === true ? "vat" : "duty"
    if (type.id === "103" || (kind !== "vat" && !/duty|preference|suspension|quota|levy|retaliat|countervail|anti.dumping/i.test(`${description} ${measure_type_series_description}`)))
      return []
    const expression = included.get(`duty_expression:${ukRef(rel, "duty_expression")}`)
    const raw = expression?.attributes?.base
    const begin = item.attributes?.effective_start_date
    const end = item.attributes?.effective_end_date
    return [{
      code: type.id,
      label: description,
      kind,
      rate: typeof raw === "string" && raw.trim() ? baseRate(raw) : "按官方措施条件",
      conditional: kind !== "vat",
      period: typeof begin === "string" ? `${begin.slice(0, 10)} 至 ${typeof end === "string" ? end.slice(0, 10) : "未列结束日期"}` : undefined,
    }]
  })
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

export function parseEuMeasures(html: string): TariffMeasure[] {
  const $ = cheerio.load(html)
  const cells = $(".td_measure_description").toArray()
  if (!cells.length) throw new Error("TARIC measures missing")
  return cells.flatMap((cell) => {
    const lead = $(cell).find("td").first()
    const title = lead.clone().children().remove().end().text().replace(/\s+/g, " ").trim()
    if (/^third country duty\b/i.test(title) || !/duty|preference|suspension|quota|levy|fee|retaliat|countervail|anti.dumping/i.test(title)) return []
    const period = lead.find("span").first().text().replace(/\s+/g, " ").trim()
    const raw = $(cell).find(".duty_rate").toArray().map(node => $(node).text().trim()).filter(Boolean)
    return [{
      label: title,
      kind: /fee/i.test(title) ? "fee" : "duty",
      rate: raw.length === 1 ? baseRate(raw[0]) : "按官方措施条件",
      conditional: true,
      period: period || undefined,
    }]
  })
}

async function officialResponse(request: typeof fetch, url: string | URL, accept = "application/json") {
  const options: RequestInit = { signal: AbortSignal.timeout(13_000), redirect: "manual", headers: { "User-Agent": "JingmanTariff/1.0", "Accept": accept } }
  const result = await request(url, options).catch(() => request(url, options))
  if (!result.ok) throw new Error("Official tariff source unavailable")
  return result
}

const usChapterRules = [
  {
    code: "9903.88.03",
    label: "301 对华第三批加征",
    // U.S. note 20(f), HTS Revision 23.
    tariffLines: ["85081100", "55032000"],
    source: "https://ustr.gov/issue-areas/enforcement/section-301-investigations/section-301-china/200-billion-trade-action",
  },
  {
    code: "9903.88.02",
    label: "301 对华第二批加征",
    tariffLines: ["39021000"],
    source: "https://ustr.gov/issue-areas/enforcement/section-301-investigations/section-301-china/16-billion-trade-action",
  },
  {
    code: "9903.91.01",
    label: "301 对华四年复审加征",
    tariffLines: ["72083900", "76011060"],
    source: "https://hts.usitc.gov/search?query=9903.91.01",
  },
  {
    code: "9903.82.02",
    label: "232 钢铝加征",
    tariffLines: ["72083900", "76011060"],
    source: "https://content.govdelivery.com/accounts/USDHSCBP/bulletins/41aa83d",
  },
  {
    code: "9903.05.31",
    label: "301 强迫劳动相关加征",
    tariffLines: undefined,
    source: "https://content.govdelivery.com/accounts/USDHSCBP/bulletins/421d887",
  },
] as const

export async function fetchUsChapterRates(request = fetch) {
  const rates = await Promise.all(usChapterRules.map(async ({ code }) => {
    const url = `https://hts.usitc.gov/reststop/search?keyword=${code}`
    try {
      const response = await officialResponse(request, url)
      const general = usGeneralRate(await response.json(), code)
      const percentage = typeof general === "string" && /^(?:the duty provided in the applicable subheading\s*\+\s*)?(\d+(?:\.\d+)?)\s*%$/i.exec(general.trim())
      return [code, percentage ? baseRate(`${percentage[1]}%`) : undefined] as const
    } catch {
      return [code, undefined] as const
    }
  }))
  return new Map<string, string | undefined>(rates)
}

export async function fetchTariffDetails(market: TariffMarket, product: TariffProduct, request = fetch, usChapterRates?: ReturnType<typeof fetchUsChapterRates>): Promise<TariffReading> {
  const code = tariffCode(market, product)
  if (market === "US") {
    const search = code.split(".").slice(0, 3).join(".")
    const response = await officialResponse(request, `https://hts.usitc.gov/reststop/search?keyword=${search}`)
    const rate = parseUsRate(await response.json(), code)
    const rules = usChapterRules.filter(rule => !rule.tariffLines || rule.tariffLines.some(line => code.replaceAll(".", "").startsWith(line)))
    const chapterRates = await (usChapterRates ?? fetchUsChapterRates(request))
    if (rules.some(rule => !chapterRates.get(rule.code))) return { rate }
    return {
      rate,
      measures: rules.map(({ code, label, source }) => ({ code, label, source, kind: "duty", rate: chapterRates.get(code)!, conditional: true })),
    }
  }
  if (market === "GB") {
    const query = new URL(`https://www.trade-tariff.service.gov.uk/api/v2/commodities/${code}`)
    query.searchParams.set("filter[geographical_area_id]", "CN")
    const response = await officialResponse(request, query)
    const commodity = await response.json() as UkCommodity
    const rate = parseUkRate(commodity, code)
    try {
      return { rate, measures: parseUkMeasures(commodity) }
    } catch {
      return { rate }
    }
  }
  // A commodity's detail URL is issued by TARIC with its temporary detail identifier.
  const query = new URL("measures.jsp", euRoot)
  query.search = new URLSearchParams({ Lang: "en", Taric: code, Area: "CN" }).toString()
  const index = await officialResponse(request, query, "text/html")
  const url = taricDetailsUrl(await index.text(), code)
  if (url.searchParams.get("Area") !== "CN") throw new Error("TARIC origin did not match")
  const details = await officialResponse(request, url, "text/html")
  const html = await details.text()
  return { rate: parseEuRate(html), measures: parseEuMeasures(html) }
}

function summarizeMeasures(measures: TariffMeasure[]) {
  return measures.map(({ code, label, rate, conditional, period }) =>
    `${label} ${rate}${conditional ? "（有条件）" : ""}${code ? ` [${code}]` : ""}${period ? ` ${period}` : ""}`,
  ).sort().join("；") || "未列其他税费措施"
}

export function mergeTariffRates(market: TariffMarket, previous: TariffSnapshot | undefined, rates: Partial<Record<TariffProduct["id"], TariffReading>>, now: number): TariffSnapshot {
  const archive = initialTariffSnapshot(market).rows
  const detected: TariffChange[] = []
  const rows = tariffProducts.map(({ id }) => {
    const prior = previous?.rows.find(item => item.id === id && item.rate) ?? archive.find(item => item.id === id)!
    const update = rates[id]
    if (!update) return { ...prior, stale: true, measuresStale: true }
    const { rate, measures } = update
    if (previous && !prior.baseline && prior.rate && rate !== prior.rate) detected.push({ product: id, previous: prior.rate, current: rate, detectedAt: now })
    if (measures && prior.measures) {
      const oldSummary = summarizeMeasures(prior.measures)
      const newSummary = summarizeMeasures(measures)
      if (oldSummary !== newSummary) detected.push({ product: id, kind: "measures", previous: oldSummary, current: newSummary, detectedAt: now })
    }
    return { id, rate, checkedAt: now, stale: false, measures: measures ?? prior.measures, measuresStale: !measures }
  })
  return { market, attemptedAt: now, rows, changes: [...detected, ...(previous?.changes ?? [])].slice(0, 100) }
}
