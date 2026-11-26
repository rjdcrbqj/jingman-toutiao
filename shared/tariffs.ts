export const tariffMarkets = {
  US: { label: "美国", source: "USITC 美国国际贸易委员会", url: "https://hts.usitc.gov/" },
  EU: { label: "欧盟", source: "欧盟 TARIC", url: "https://ec.europa.eu/taxation_customs/dds2/taric/taric_consultation.jsp?Lang=en" },
  GB: { label: "英国（大不列颠）", source: "HMRC 英国税则", url: "https://www.trade-tariff.service.gov.uk/" },
} as const

export type TariffMarket = keyof typeof tariffMarkets
export const tariffProducts = [
  { id: "steel", name: "钢铁（热轧非合金钢卷，宽≥600 mm、厚<3 mm，未镀涂，非再轧用）", hs: "720839", codes: { US: "7208.39.00", EU: "7208390090", GB: "7208390090" } },
  { id: "aluminum", name: "铝（未锻轧非合金铝锭）", hs: "760110", codes: { US: "7601.10.60", EU: "7601109000", GB: "7601109000" } },
  { id: "polypropylene", name: "塑料（普通聚丙烯，初级形状）", hs: "390210", codes: { US: "3902.10.00.00", EU: "3902100090", GB: "3902100090" } },
  { id: "polyester", name: "聚酯纤维（涤纶短纤，未梳理）", hs: "550320", codes: { US: "5503.20.00", EU: "5503200000", GB: "5503200000" } },
  { id: "hairdryer", name: "电吹风", hs: "851631", codes: { US: "8516.31.00.00", EU: "8516310000", GB: "8516310000" } },
  { id: "vacuum", name: "吸尘器（≤1,500 W、集尘容量≤20 L）", hs: "850811", codes: { US: "8508.11.00.00", EU: "8508110000", GB: "8508110000" } },
  { id: "microwave", name: "微波炉", hs: "851650", codes: { US: "8516.50.00", EU: "8516500000", GB: "8516500000" } },
  { id: "iron", name: "电熨斗（非旅行型）", hs: "851640", codes: { US: "8516.40.40.00", EU: "8516400000", GB: "8516400000" } },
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
  return product.codes[market]
}

export function tariffSource(market: TariffMarket, product: TariffProduct) {
  const code = tariffCode(market, product)
  if (market === "US") return `${tariffMarkets.US.url}?query=${code}`
  if (market === "GB") return `${tariffMarkets.GB.url}commodities/${code}?country=CN`
  return `https://ec.europa.eu/taxation_customs/dds2/taric/measures.jsp?Lang=en&Taric=${code}&Area=CN`
}
const verifiedOn = Date.UTC(2026, 10, 26)
const checkedRates: Record<TariffMarket, Record<TariffProduct["id"], string>> = {
  US: { steel: "0%", aluminum: "0%", polypropylene: "6.5%", polyester: "4.3%", hairdryer: "3.9%", vacuum: "0%", microwave: "2%", iron: "2.8%" },
  EU: { steel: "0%", aluminum: "3%", polypropylene: "6.5%", polyester: "4%", hairdryer: "2.7%", vacuum: "2.2%", microwave: "5%", iron: "2.7%" },
  GB: { steel: "50%", aluminum: "2%", polypropylene: "6%", polyester: "0%", hairdryer: "2%", vacuum: "2%", microwave: "4%", iron: "2%" },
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
