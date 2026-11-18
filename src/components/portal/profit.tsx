import { useState } from "react"
import { calculateProfit } from "@shared/profit"
import { ProfitHistory } from "./profit-history"

const fields = {
  price: "商品售价（USD/件）",
  shipping: "向买家收取运费（USD/件）",
  units: "发货销量（件）",
  returns: "全额退款退货（件）",
  exchange: "汇率（1 USD 折合人民币）",
  purchase: "采购成本（人民币/件）",
  inbound: "头程运费（人民币/件）",
  other: "其他成本（人民币/件）",
  commission: "销售佣金（%）",
  advertising: "站内广告（%）",
  promotion: "站内促销（%）",
  external: "站外营销（%）",
  returnCost: "每笔退货净额外成本（USD）",
  length: "包装长（cm）",
  width: "包装宽（cm）",
  height: "包装高（cm）",
  weight: "包装实重（kg）",
  divisor: "体积重量除数（cm³/kg）",
  fba: "FBA 配送费（USD/件）",
  low: "1–9 月仓储费（USD/件）",
  peak: "10–12 月仓储费（USD/件）",
  fbm: "FBM 自配送费（USD/件）",
  own: "FBM 自有仓储费（USD/件）",
}
type Field = keyof typeof fields
const requiredFields: Field[] = ["price", "exchange", "units", "commission", "fba", "low", "peak", "fbm", "own"]
const percentageFields: Field[] = ["commission", "advertising", "promotion", "external"]

const groups: { label: string, keys: Field[] }[] = [
  { label: "商品规格", keys: ["length", "width", "height", "weight", "divisor"] },
  { label: "收入与销量", keys: ["price", "shipping", "units", "exchange"] },
  { label: "商品与营销成本", keys: ["purchase", "inbound", "other", "commission", "advertising", "promotion", "external", "returns", "returnCost"] },
]
const fulfillment = {
  FBA: { delivery: "fba", storage: [{ key: "low", label: "1–9 月" }, { key: "peak", label: "10–12 月" }] },
  FBM: { delivery: "fbm", storage: [{ key: "own", label: "自配送" }] },
} as const
const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "USD" })
const yuan = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" })
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 })

export function ProfitCalculator({ mode, active, referenceRate }: { mode: keyof typeof fulfillment, active: boolean, referenceRate: number | null }) {
  const [values, setValues] = useState<Partial<Record<Field, string>>>({ units: "1", divisor: "5000" })
  const [calculated, setCalculated] = useState(false)
  const exchange = values.exchange ?? referenceRate?.toFixed(6) ?? ""
  const number = (key: Field) => Number(values[key] ?? "")
  const input = {
    price: number("price"),
    shipping: number("shipping"),
    units: number("units"),
    returns: number("returns"),
    exchange: Number(exchange),
    purchase: number("purchase"),
    inbound: number("inbound"),
    other: number("other"),
    commission: number("commission"),
    advertising: number("advertising"),
    promotion: number("promotion"),
    external: number("external"),
    returnCost: number("returnCost"),
  }
  const valid = input.price > 0 && input.exchange > 0 && input.units >= 1 && input.returns <= input.units
  const volumeWeight = number("length") * number("width") * number("height") / number("divisor")
  const { delivery, storage } = fulfillment[mode]
  const deliveryFields = [delivery, ...storage.map(({ key }) => key)]
  const visibleGroups = [...groups, { label: `${mode} 配送与仓储`, keys: deliveryFields }]
  const results = calculated && valid
    ? storage.map(({ key }) => calculateProfit(input, number(delivery), number(key)))
    : []
  const currency = (value: number) => `${money.format(value)} / ${yuan.format(value * input.exchange)}`
  const ratio = (value: number | null) => value === null ? "—" : percent.format(value)
  function restore(record: unknown) {
    const saved = record as { version?: unknown, mode?: unknown, values?: Record<string, unknown> } | null
    const invalid = () => new Error("这条测算记录的格式无效，无法恢复")
    if (saved?.version !== 1 || saved.mode !== mode || !saved.values || Array.isArray(saved.values)) throw invalid()
    const restored: Partial<Record<Field, string>> = {}
    for (const key of visibleGroups.flatMap(group => group.keys)) {
      const value = saved.values[key]
      if (!requiredFields.includes(key) && (value === undefined || value === "")) continue
      if (typeof value !== "string" || !value.trim() || !Number.isFinite(Number(value)) || Number(value) < 0) throw invalid()
      if (percentageFields.includes(key) && Number(value) > 100) throw invalid()
      restored[key] = value
    }
    if (Number(restored.price) <= 0 || Number(restored.exchange) <= 0 || !Number.isSafeInteger(Number(restored.units))
      || Number(restored.units) < 1 || !Number.isSafeInteger(Number(restored.returns ?? 0))
      || Number(restored.returns ?? 0) > Number(restored.units) || Number(restored.divisor ?? 1) < 1) {
      throw invalid()
    }
    setValues(restored)
    setCalculated(true)
  }
  return (
    <section className="fx-panel" hidden={!active}>
      <h2>{`${mode} 利润计算器`}</h2>
      <p className="fx-note">
        {`输入美元售价、人民币成本和汇率，测算${mode === "FBA" ? "亚马逊配送" : "卖家自配送"}利润。费用按填入值估算，可到`}
        <a href="https://sell.amazon.com/pricing/estimate" target="_blank" rel="noopener noreferrer">亚马逊官方费用工具 ↗</a>
        核对。平台费用需手动填写，无费用请填 0。
      </p>
      <form onSubmit={(event) => {
        event.preventDefault()
        setValues(previous => ({ ...previous, exchange }))
        setCalculated(true)
      }}
      >
        {visibleGroups.map(({ label, keys }) => (
          <div key={label}>
            <h3>{label}</h3>
            <div className="fx-calculator profit-fields">
              {keys.map(key => (
                <label className="fx-field" key={key}>
                  <span>{fields[key]}</span>
                  <input
                    type="number"
                    min={key === "units" || key === "divisor" ? 1 : 0}
                    max={key === "returns" ? input.units : percentageFields.includes(key) ? 100 : undefined}
                    step={["units", "returns"].includes(key) ? 1 : "any"}
                    required={requiredFields.includes(key)}
                    value={key === "exchange" ? exchange : values[key] ?? ""}
                    onChange={(event) => {
                      setValues({ ...values, [key]: event.target.value })
                      setCalculated(false)
                    }}
                  />
                  {key === "exchange" && <small>自动带入参考汇率，可改填实际结算汇率。</small>}
                </label>
              ))}
            </div>
            {label === "商品规格" && Number.isFinite(volumeWeight) && volumeWeight > 0 && <p className="fx-note">{`参考体积重量 ${volumeWeight.toFixed(3)} kg。实际计费重量和配送费按承运商或平台规则核对。`}</p>}
          </div>
        ))}
        <button type="submit" className="refresh-button">计算利润</button>
      </form>
      {calculated && !valid && <p role="alert" className="fx-note">售价和汇率必须大于零，退货数不能超过发货销量。</p>}
      {results.length > 0 && (
        <div aria-live="polite">
          <h3>利润测算结果</h3>
          <div className="fx-table-wrap">
            <table className="fx-table">
              <thead>
                <tr>
                  <th scope="col">指标</th>
                  {storage.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {([
                  ["退款后收入", results.map(result => currency(result.revenue))],
                  ["总成本", results.map(result => currency(result.costs))],
                  ["净利润", results.map(result => currency(result.profit))],
                  ["每发货件净利润", results.map(result => currency(result.perUnit))],
                  ["净利润率", results.map(result => ratio(result.margin))],
                  ["ROI", results.map(result => ratio(result.roi))],
                ] as const).map(([label, cells]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {cells.map((cell, index) => <td key={index}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fx-note">净利润率按退款后收入计算，ROI 按总成本计算。营销按发货商品售价计提。退款订单仍计采购、配送等支出，退货费请填扣除佣金返还以外的额外净成本。税费、附加费可按每件摊入其他成本。</p>
        </div>
      )}
      {active && <ProfitHistory mode={mode} snapshot={results.length ? { version: 1, mode, values: { ...values, exchange }, results } : null} restore={restore} />}
    </section>
  )
}
