import { describe, expect, it } from "vitest"
import { mergeTariffRates, parseEuRate, parseUkMeasures, parseUkRate, parseUsRate, taricDetailsUrl } from "../server/tariffs"
import { tariffCode, tariffProducts } from "../shared/tariffs"

describe("tariff checks", () => {
  it("uses the US general rate for the exact tariff line", () => {
    expect(parseUsRate([{ htsno: "8516.32.00.00", general: "1%" }, { htsno: "8516.31.00.00", general: "3.9%", special: "Free" }], "8516310000")).toBe("3.9%")
    expect(() => parseUsRate([{ htsno: "8516.31.00.00", general: "" }], "8516310000")).toThrow()
  })

  it("uses the UK import summary linked to the requested declarable code", () => {
    const data = {
      data: { attributes: { goods_nomenclature_item_id: "8516310000", declarable: true }, relationships: { import_trade_summary: { data: { id: "summary" } } } },
      included: [{ id: "summary", type: "import_trade_summary", attributes: { basic_third_country_duty: "<span>2.00</span> %", preferential_tariff_duty: "0%" } }],
    }
    expect(parseUkRate(data, "8516310000")).toBe("2%")
    expect(() => parseUkRate(data, "8516320000")).toThrow()
  })

  it("validates the TARIC detail link and reads the common customs duty only", () => {
    const detail = "https://ec.europa.eu/taxation_customs/dds2/taric/measures_details.jsp?Taric=8516310000&amp;Sid=sample"
    expect(taricDetailsUrl(`<iframe src='${detail}'></iframe>`, "8516310000").hostname).toBe("ec.europa.eu")
    expect(() => taricDetailsUrl(`<iframe src='${detail.replace("ec.europa.eu", "example.com")}'></iframe>`, "8516310000")).toThrow()
    const html = "<table><tr><td class=\"td_measure_description\">Anti-dumping duty <span class=\"duty_rate\">20%</span></td></tr><tr><td class=\"td_measure_description\">Third country duty <span class=\"duty_rate\">2.70 %</span></td></tr></table>"
    expect(parseEuRate(html)).toBe("2.7%")
  })

  it("keeps prior rates when a source fails and records only verified changes", () => {
    const [a, b] = tariffProducts
    const previous = mergeTariffRates("US", undefined, { [a.id]: { rate: "2%" }, [b.id]: { rate: "4%" } }, 1000)
    expect(previous.changes).toEqual([])
    const current = mergeTariffRates("US", previous, { [a.id]: { rate: "3%" } }, 2000)
    expect(current.rows.find(row => row.id === b.id)).toMatchObject({ rate: "4%", checkedAt: 1000, stale: true })
    expect(current.changes).toEqual([{ product: a.id, previous: "2%", current: "3%", detectedAt: 2000 }])
    expect(mergeTariffRates("US", current, { [a.id]: { rate: "3%" } }, 3000).changes).toEqual(current.changes)
  })
})

describe("origin-specific tariff measures", () => {
  it("matches the vacuum by tariff line and keeps Chapter 99 charges conditional", async () => {
    const { fetchTariffDetails, fetchUsChapterRates } = await import("../server/tariffs")
    const vacuum = tariffProducts.find(product => product.id === "vacuum")!
    const samples = {
      "8508.11.00": [{ htsno: "8508.11.00.00", general: "Free" }],
      "9903.88.03": [{ htsno: "9903.88.03", general: "The duty provided in the applicable subheading + 25%" }],
      "9903.05.31": [{ htsno: "9903.05.31", general: "The duty provided in the applicable subheading + 12.5%" }],
    }
    const request: typeof fetch = async (input) => {
      const code = new URL(String(input)).searchParams.get("keyword")!
      return Response.json(samples[code as keyof typeof samples] ?? [])
    }
    const result = await fetchTariffDetails("US", vacuum, request, fetchUsChapterRates(request))
    expect(result).toMatchObject({
      rate: "0%",
      measures: [
        { code: "9903.88.03", rate: "25%", conditional: true },
        { code: "9903.05.31", rate: "12.5%", conditional: true },
      ],
    })
  })

  it("reads relevant EU measures and marks a condition instead of summing rates", async () => {
    const { parseEuMeasures } = await import("../server/tariffs")
    const html = "<table><tr><td class=\"td_measure_description\"><table><tr><td>Low-value consignment customs duty <span>(01-11-2026 - )</span></td><td><span class=\"duty_rate\">3.00 EUR</span></td></tr></table></td></tr><tr><td class=\"td_measure_description\"><table><tr><td>Supplementary unit <span>(01-01-2007 - )</span></td><td><span class=\"duty_rate\">p/st</span></td></tr></table></td></tr></table>"
    expect(parseEuMeasures(html)).toEqual([
      { kind: "duty", label: "Low-value consignment customs duty", rate: "3.00 EUR", conditional: true, period: "(01-11-2026 - )" },
    ])
  })

  it("joins UK import measures to rates and keeps VAT separate", () => {
    const data: Parameters<typeof parseUkMeasures>[0] = {
      data: { relationships: { import_measures: { data: [{ id: "mfn" }, { id: "vat" }] } } },
      included: [
        { type: "measure", id: "mfn", relationships: { measure_type: { data: { id: "103" } } } },
        { type: "measure", id: "vat", attributes: { vat: true }, relationships: { measure_type: { data: { id: "305" } }, duty_expression: { data: { id: "rate" } } } },
        { type: "measure_type", id: "103", attributes: { description: "Third country duty" } },
        { type: "measure_type", id: "305", attributes: { description: "Value added tax" } },
        { type: "duty_expression", id: "rate", attributes: { base: "20.00 %" } },
      ],
    }
    expect(parseUkMeasures(data)).toEqual([{ code: "305", kind: "vat", rate: "20%", conditional: false, label: "Value added tax" }])
    expect(() => parseUkMeasures({ data: data.data, included: [] })).toThrow()
  })

  it("introduces a measure baseline silently and detects a changed charge once", () => {
    const [sample] = tariffProducts
    const original = mergeTariffRates("US", undefined, { [sample.id]: { rate: "0%" } }, 1000)
    const measure = { code: "9903.88.03", kind: "duty", label: "301", rate: "25%", conditional: true } as const
    const res = mergeTariffRates("US", original, { [sample.id]: { rate: "0%", measures: [measure] } }, 2000)
    expect(res.changes).toEqual([])
    const stale = mergeTariffRates("US", res, { [sample.id]: { rate: "0%" } }, 3000)
    expect(stale.rows[0]).toMatchObject({ measures: [measure], measuresStale: true })
    const changed = mergeTariffRates("US", stale, { [sample.id]: { rate: "0%", measures: [{ ...measure, rate: "30%" }] } }, 4000)
    expect(changed.changes).toEqual([{ product: sample.id, kind: "measures", previous: "301 25%（有条件） [9903.88.03]", current: "301 30%（有条件） [9903.88.03]", detectedAt: 4000 }])
  })
})

it("lists the four common materials first with market-specific codes", () => {
  expect(tariffProducts.slice(0, 4).map(product => product.id)).toEqual(["steel", "aluminum", "polypropylene", "polyester"])
  const steel = tariffProducts[0]
  expect(tariffCode("US", steel)).toBe("7208.39.00")
  expect(tariffCode("GB", steel)).toBe("7208390090")
  expect(tariffCode("EU", steel)).toBe("7208390090")
})
