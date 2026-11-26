export const tariffMarkets = {
  US: { label: "美国", source: "USITC 美国国际贸易委员会", url: "https://hts.usitc.gov/" },
  EU: { label: "欧盟", source: "欧盟 TARIC", url: "https://ec.europa.eu/taxation_customs/dds2/taric/taric_consultation.jsp?Lang=en" },
  GB: { label: "英国（大不列颠）", source: "HMRC 英国税则", url: "https://www.trade-tariff.service.gov.uk/" },
} as const

export type TariffMarket = keyof typeof tariffMarkets
export const tariffProducts = [
  { id: "hairdryer", name: "电吹风", hs: "851631" },
  { id: "vacuum", name: "吸尘器（≤1,500 W、集尘容量≤20 L）", hs: "850811" },
  { id: "microwave", name: "微波炉", hs: "851650" },
  { id: "iron", name: "电熨斗（非旅行型）", hs: "851640" },
] as const

export type TariffProduct = typeof tariffProducts[number]
export interface TariffMeasure {
  code?: string
  label: string
  kind: "duty" | "vat" | "fee"
  rate: string
  conditional: boolean
  period?: string
  source?: string
}

export interface TariffReading {
  rate: string
  measures?: TariffMeasure[]
}

export interface TariffRow {
  id: TariffProduct["id"]
  rate: string | null
  checkedAt: number | null
  stale: boolean
  baseline?: boolean
  measures?: TariffMeasure[]
  measuresStale?: boolean
}
export interface TariffChange {
  product: TariffProduct["id"]
  kind?: "measures"
  previous: string
  current: string
  detectedAt: number
}
export interface TariffSnapshot {
  market: TariffMarket
  attemptedAt: number
  rows: TariffRow[]
  changes: TariffChange[]
}

export function tariffCode(market: TariffMarket, product: TariffProduct) {
  if (market === "US" && product.id === "iron") return "8516.40.40.00"
  if (market !== "US") return `${product.hs}0000`
  const suffix = (product.id === "hairdryer" || product.id === "vacuum") ? ".00" : ""
  return `${product.hs.slice(0, 4)}.${product.hs.slice(4)}.00${suffix}`
}

export function tariffSource(market: TariffMarket, product: TariffProduct) {
  const code = tariffCode(market, product)
  if (market === "US") return `${tariffMarkets.US.url}?query=${code}`
  if (market === "GB") return `${tariffMarkets.GB.url}commodities/${code}?country=CN`
  return `https://ec.europa.eu/taxation_customs/dds2/taric/measures.jsp?Lang=en&Taric=${code}&Area=CN`
}
const verifiedOn = Date.UTC(2026, 10, 26)
const checkedRates: Record<TariffMarket, Record<TariffProduct["id"], string>> = {
  US: { hairdryer: "3.9%", vacuum: "0%", microwave: "2%", iron: "2.8%" },
  EU: { hairdryer: "2.7%", vacuum: "2.2%", microwave: "5%", iron: "2.7%" },
  GB: { hairdryer: "2%", vacuum: "2%", microwave: "4%", iron: "2%" },
}

/** Official rates verified on the displayed date. The server supersedes these rows when it refreshes successfully. */
export function initialTariffSnapshot(market: TariffMarket): TariffSnapshot {
  return {
    market,
    attemptedAt: 0,
    rows: tariffProducts.map(({ id }) => ({ id, rate: checkedRates[market][id], checkedAt: verifiedOn, stale: true, baseline: true })),
    changes: [],
  }
}
