import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { BankQuote, ExchangeSnapshot, ReferenceRates } from "@shared/exchange"
import { bankLinks, bankSource, commonCurrencies, convertCurrency, currencyName, formatExchange, referenceSource } from "@shared/exchange"
import "./exchange.css"
import { ProfitCalculator } from "./profit"
import { TariffTools } from "./tariffs"

const fbaSection = "FBA 利润计算器"
const fbmSection = "FBM 利润计算器"
const tariffSection = "关税查询与变动提醒"
const sections = ["人民币汇率牌价", "汇率换算器", "在线汇率换算", fbaSection, fbmSection, tariffSection] as const
type Section = typeof sections[number]
function dateTime(value: string | number) {
  return new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
}

async function getExchange<T>(kind: string): Promise<ExchangeSnapshot<T>> {
  const response = await fetch(`/api/tools/exchange?kind=${kind}`, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error("汇率来源暂时不可用")
  return response.json()
}

export function ExchangeTools() {
  const [section, setSection] = useState<Section>("人民币汇率牌价")
  const [search, setSearch] = useState("")
  const [amount, setAmount] = useState("100")
  const [from, setFrom] = useState("USD")
  const [to, setTo] = useState("CNY")
  const isProfitSection = section === fbaSection || section === fbmSection
  const isTariffSection = section === tariffSection
  const bank = useQuery({ queryKey: ["exchange", "bank"], queryFn: () => getExchange<BankQuote[]>("bank"), staleTime: 60000, retry: 1, enabled: !isProfitSection && !isTariffSection })
  const reference = useQuery({ queryKey: ["exchange", "reference"], queryFn: () => getExchange<ReferenceRates>("reference"), staleTime: 3600000, retry: 1, enabled: section !== sections[0] && !isTariffSection })
  const data = reference.data?.data
  const codes = data ? [...commonCurrencies.filter(code => data.rates[code]), ...Object.keys(data.rates).filter(code => !commonCurrencies.includes(code)).sort()] : commonCurrencies
  const validAmount = amount.trim() !== "" && Number.isFinite(Number(amount)) && Number(amount) >= 0
  const result = data && validAmount ? convertCurrency(Number(amount), from, to, data.rates) : null
  const query = search.trim().toLowerCase()
  const active = section === sections[0] ? bank : reference
  const isOldReference = data && Date.now() - Date.parse(data.publishedAt) > 48 * 3600000
  const usdCny = data && !reference.data?.stale && !isOldReference
    ? convertCurrency(1, "USD", "CNY", data.rates)
    : null
  const bankIsOld = bank.data?.data.some(row => new Date(row.publishedAt).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }) !== new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }))
  const pickPair = (code: string, target = "CNY") => {
    setFrom(code)
    setTo(target)
    setSection(sections[1])
  }
  const currencySelect = (label: string, value: string, change: (value: string) => void) => (
    <label className="fx-field">
      <span>{label}</span>
      <select value={value} onChange={event => change(event.target.value)}>
        {codes.map(code => (
          <option key={code} value={code}>
            {currencyName(code)}
            {" "}
            ·
            {" "}
            {code}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <main id="news-content" className="fx-tools">
      <div className="fx-tabs" aria-label="常用工具">
        {sections.map(item => (
          <button
            key={item}
            type="button"
            aria-pressed={section === item}
            onClick={() => {
              setSection(item)
              setSearch("")
            }}
          >
            {item}
          </button>
        ))}
      </div>
      <ProfitCalculator mode="FBA" active={section === fbaSection} referenceRate={usdCny} />
      <ProfitCalculator mode="FBM" active={section === fbmSection} referenceRate={usdCny} />
      {isTariffSection && <TariffTools />}
      <div hidden={isProfitSection || isTariffSection}>
        <section className="fx-panel">
          <div className="fx-heading">
            <div>
              <p className="fx-eyebrow">常用工具 / 汇率换算</p>
              <h2>{section === sections[0] ? "今日人民币汇率牌价" : section}</h2>
              <p>{section === sections[0] ? "中国银行公开牌价 · 100 外币折合人民币（元）" : "参考汇率换算 · 支持人民币及多国货币"}</p>
            </div>
            <button
              className="refresh-button"
              type="button"
              disabled={active.isFetching}
              onClick={() => {
                void active.refetch()
              }}
            >
              {active.isFetching ? "更新中…" : "刷新汇率"}
            </button>
          </div>
          <p className="fx-note">{section === sections[0] ? "买入、卖出均从银行角度定义；中行折算价不等同于现汇成交价。实际交易以银行报价为准。" : "参考汇率通常每日更新，不代表银行实时买卖价，计算结果未包含手续费。"}</p>
          {active.isPending && <p role="status" className="fx-message">正在获取汇率…</p>}
          {active.isError && (
            <p role="alert" className="fx-message fx-warning">
              暂时无法更新汇率。可点击“刷新汇率”重试，或使用下方银行官方入口。
              {active.data ? "当前保留上次成功获取的数据。" : "尚无可用数据，暂不能计算。"}
            </p>
          )}
          {active.data?.stale && <p role="status" className="fx-message fx-warning">来源更新失败，以下为历史缓存，请核对发布时间后使用。</p>}
          {section === sections[0] && bank.data && (
            <>
              <p className="fx-meta">
                来源：
                <a href={bankSource} target="_blank" rel="noopener noreferrer">中国银行官方牌价 ↗</a>
                {" "}
                · 本站获取：
                {dateTime(bank.data.fetchedAt)}
                （北京时间）
              </p>
              {bankIsOld && <p className="fx-note fx-warning">部分币种最新报价并非今日，请以各行发布时间为准。</p>}
              <label className="fx-search">
                <span>搜索货币</span>
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="例如：美元、日元" />
              </label>
              <div className="fx-table-wrap" tabIndex={0} aria-label="银行牌价表，可横向滚动">
                <table className="fx-table">
                  <caption>中国银行人民币汇率牌价 · 每 100 外币</caption>
                  <thead><tr>{["货币名称", "现汇买入价", "现钞买入价", "现汇卖出价", "现钞卖出价", "中行折算价", "发布时间（北京时间）"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                  <tbody>
                    {bank.data.data.filter(row => row.name.includes(query)).map(row => (
                      <tr key={row.name}>
                        <th scope="row">{row.name}</th>
                        {[row.exchangeBuy, row.cashBuy, row.exchangeSell, row.cashSell, row.conversion].map((value, index) => <td key={index}>{formatExchange(value)}</td>)}
                        <td>{dateTime(row.publishedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!bank.data.data.some(row => row.name.includes(query)) && <p className="fx-message">未找到该货币，请修改搜索条件。</p>}
              <p className="fx-note">“—”表示来源未公布该项报价，不按零计算。本站牌价缓存约 5 分钟。</p>
            </>
          )}
          {section !== sections[0] && (
            <>
              {data && (
                <p className="fx-meta">
                  数据来源：
                  <a href={referenceSource} target="_blank" rel="noopener noreferrer">ExchangeRate-API ↗</a>
                  {" "}
                  · 更新：
                  {dateTime(data.publishedAt)}
                  （北京时间）
                </p>
              )}
              {isOldReference && <p role="status" className="fx-warning">参考汇率已超过 48 小时未更新，以下仅供历史参考。</p>}
              <div className="fx-calculator">
                <label className="fx-field">
                  <span>换算金额</span>
                  <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={event => setAmount(event.target.value)} aria-invalid={!validAmount} />
                </label>
                {currencySelect("原始货币", from, setFrom)}
                {section === sections[1] && (
                  <>
                    <button
                      className="fx-swap"
                      type="button"
                      aria-label="交换货币"
                      onClick={() => {
                        setFrom(to)
                        setTo(from)
                      }}
                    >
                      ⇄
                    </button>
                    {currencySelect("目标货币", to, setTo)}
                  </>
                )}
              </div>
              {!validAmount && <p role="alert" className="fx-warning">请输入大于或等于 0 的有效金额。</p>}
              {section === sections[1] && (
                <>
                  <div className="fx-result" aria-live="polite">
                    <span>参考换算结果</span>
                    <strong>
                      {formatExchange(result)}
                      {" "}
                      <small>{to}</small>
                    </strong>
                    {data && (
                      <p>
                        1
                        {from}
                        {" "}
                        ≈
                        {formatExchange(convertCurrency(1, from, to, data.rates))}
                        {" "}
                        {to}
                      </p>
                    )}
                  </div>
                  <h3>常用货币快捷换算</h3>
                  <div className="fx-shortcuts">
                    {commonCurrencies.filter(code => code !== "CNY").map(code => (
                      <button key={code} type="button" onClick={() => pickPair(code)}>
                        {currencyName(code)}
                        兑人民币
                      </button>
                    ))}
                    <button type="button" onClick={() => pickPair("CNY", "USD")}>人民币兑美元</button>
                    <button type="button" onClick={() => pickPair("CNY", "EUR")}>人民币兑欧元</button>
                  </div>
                </>
              )}
              {section === sections[2] && (
                <>
                  <p className="fx-note">输入金额后，同时查看可兑换的各币种金额；最后一列为每 100 单位外币折合人民币的参考值。</p>
                  <label className="fx-search">
                    <span>搜索货币</span>
                    <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="货币名称或代码，如 USD" />
                  </label>
                  {data && (
                    <div className="fx-table-wrap" tabIndex={0} aria-label="在线汇率换算结果，可横向滚动">
                      <table className="fx-table">
                        <caption>
                          参考汇率 ·
                          {validAmount ? amount : "—"}
                          {" "}
                          {from}
                          {" "}
                          在线换算
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">货币名称</th>
                            <th scope="col">货币代码</th>
                            <th scope="col">可兑换金额</th>
                            <th scope="col">100 外币兑人民币</th>
                            <th scope="col">换算工具</th>
                          </tr>
                        </thead>
                        <tbody>
                          {codes.filter(code => `${currencyName(code)} ${code}`.toLowerCase().includes(query)).map(code => (
                            <tr key={code}>
                              <th scope="row">{currencyName(code)}</th>
                              <td>{code}</td>
                              <td>{formatExchange(validAmount ? convertCurrency(Number(amount), from, code, data.rates) : null)}</td>
                              <td>{formatExchange(convertCurrency(100, code, "CNY", data.rates))}</td>
                              <td>
                                <button type="button" onClick={() => pickPair(code)}>
                                  {code}
                                  /CNY 计算
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {data && !codes.some(code => `${currencyName(code)} ${code}`.toLowerCase().includes(query)) && <p className="fx-message">未找到该货币，请修改搜索条件。</p>}
                </>
              )}
            </>
          )}
        </section>
        <section className="fx-panel">
          <h2>银行官方汇率牌价</h2>
          <p className="fx-note">点击直达银行官方发布页面，查看该行最新报价。</p>
          <div className="fx-banks">
            {bankLinks.map(bank => (
              <a key={bank.name} href={bank.url} target="_blank" rel="noopener noreferrer">
                <img className="fx-bank-logo" src={bank.icon} alt="" width={24} height={24} loading="lazy" />
                {bank.name}
                <span aria-hidden="true">↗</span>
              </a>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
