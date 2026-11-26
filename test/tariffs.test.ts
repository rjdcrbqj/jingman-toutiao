import { describe, expect, it } from "vitest"
import { mergeTariffRates, parseEuRate, parseUkRate, parseUsRate, taricDetailsUrl } from "../server/tariffs"
import { tariffProducts } from "../shared/tariffs"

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
    const previous = mergeTariffRates("US", undefined, { [a.id]: "2%", [b.id]: "4%" }, 1000)
    expect(previous.changes).toEqual([])
    const current = mergeTariffRates("US", previous, { [a.id]: "3%" }, 2000)
    expect(current.rows.find(row => row.id === b.id)).toMatchObject({ rate: "4%", checkedAt: 1000, stale: true })
    expect(current.changes).toEqual([{ product: a.id, previous: "2%", current: "3%", detectedAt: 2000 }])
    expect(mergeTariffRates("US", current, { [a.id]: "3%" }, 3000).changes).toEqual(current.changes)
  })
})
