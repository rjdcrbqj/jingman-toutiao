import { useState } from "react"
import { useQueries, useQuery } from "@tanstack/react-query"
import { initialTariffSnapshot, tariffCode, tariffMarkets, tariffProducts, tariffSource } from "@shared/tariffs"
import type { TariffMarket, TariffProduct, TariffSnapshot } from "@shared/tariffs"

const watchKey = "jingman.tariffs.watch.v1"
type Watches = Record<string, number>

function loadWatches(): Watches {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(watchKey) ?? "{}")
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).filter(([key, date]) => /^(?:US|EU|GB):[a-z-]+$/.test(key) && typeof date === "number" && Number.isFinite(date)))
  } catch {}
  return {}
}

const dateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
})

async function loadTariffs(market: TariffMarket, signal: AbortSignal): Promise<TariffSnapshot> {
  const response = await fetch(`/api/tools/tariffs?market=${market}`, { signal })
  if (!response.ok) throw new Error("暂时无法读取关税数据")
  return response.json()
}

const localizedMeasures: Record<string, string> = {
  "Value added tax": "进口增值税",
  "Airworthiness tariff suspension": "航空适航关税暂停",
  "Low-value consignment customs duty": "低价值包裹关税",
  "Union handling fee": "欧盟处理费",
  "Definitive anti-dumping duty": "反倾销税",
  "Definitive countervailing duty": "反补贴税",
  "Non preferential tariff quota": "非优惠关税配额",
  "Non preferential tariff quota under authorised use": "限指定用途的非优惠关税配额",
}

export function TariffTools() {
  const [market, setMarket] = useState<TariffMarket>("US")
  const [term, setTerm] = useState("")
  const [watches, setWatches] = useState(loadWatches)
  const [storageWarning, setStorageWarning] = useState(false)
  const query = useQuery({
    queryKey: ["tariffs", market],
    queryFn: ({ signal }) => loadTariffs(market, signal),
    placeholderData: initialTariffSnapshot(market),
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: 1,
  })
  const snapshot = query.data ?? initialTariffSnapshot(market)
  const scope = tariffMarkets[market]
  const products = tariffProducts.filter(p => [p.name, p.hs, tariffCode(market, p)].some(value => value.includes(term.trim())))
  const otherMarkets = (Object.keys(tariffMarkets) as TariffMarket[]).filter(code => code !== market
    && Object.keys(watches).some(key => key.startsWith(`${code}:`)))
  const otherQueries = useQueries({
    queries: otherMarkets.map(code => ({
      queryKey: ["tariffs", code],
      queryFn: ({ signal }: { signal: AbortSignal }) => loadTariffs(code, signal),
      staleTime: 60_000,
      refetchInterval: 60_000,
      retry: 1,
    })),
  })
  const changes = [query.data, ...otherQueries.map(result => result.data)].flatMap(snapshot => snapshot?.changes
    .filter((change) => {
      const followedAt = watches[`${snapshot.market}:${change.product}`]
      return typeof followedAt === "number" && change.detectedAt >= followedAt
    })
    .map(change => ({ ...change, market: snapshot.market })) ?? []).sort((a, b) => b.detectedAt - a.detectedAt)

  function toggle(product: TariffProduct) {
    const key = `${market}:${product.id}`
    const next = { ...watches }
    if (typeof next[key] === "number") delete next[key]
    else next[key] = Date.now()
    setWatches(next)
    try {
      localStorage.setItem(watchKey, JSON.stringify(next))
    } catch {
      setStorageWarning(true)
    }
  }

  return (
    <section className="fx-panel">
      <div className="fx-heading">
        <div>
          <h2>关税查询与变动提醒</h2>
          <p>中国原产商品的进口税率与变动提醒</p>
        </div>
        <button type="button" className="refresh-button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching ? "核对中…" : "刷新"}
        </button>
      </div>
      <div className="fx-tariff-controls">
        <label className="fx-field">
          <span>进口国家／地区</span>
          <select
            value={market}
            onChange={(event) => {
              setMarket(event.target.value as TariffMarket)
              setTerm("")
            }}
          >
            {Object.entries(tariffMarkets).map(([code, info]) => <option value={code} key={code}>{info.label}</option>)}
          </select>
        </label>
        <label className="fx-field">
          <span>搜索产品或税号</span>
          <input type="search" placeholder="例如：钢铁、聚丙烯、720839" value={term} onChange={event => setTerm(event.target.value)} />
        </label>
      </div>
      <p className="fx-note">基础税率和其他措施分别列示。实际应缴金额取决于进口日期、商品规格和适用豁免。标为有条件的税费需先核对适用条件。</p>
      {market === "US" && <p className="fx-note">美国附加税列出已核对的 301 和 232 措施。反倾销税、反补贴税及豁免请查阅官方税则。</p>}
      {storageWarning && <p className="fx-message fx-warning" role="status">浏览器存储不可用，关注仅在本次打开页面期间有效。</p>}
      {query.isError && <p className="fx-message fx-warning" role="alert">暂时无法读取税率，请重试或打开表中的官方税则。</p>}
      {query.isPlaceholderData && query.isFetching && <p className="fx-message" role="status">正在读取官方税则…</p>}
      <div className="fx-table-wrap" tabIndex={0} aria-label="基础进口关税表，可横向滚动">
        <table className="fx-table fx-tariff-table">
          <caption>
            <a href={scope.url} target="_blank" rel="noreferrer">{scope.source}</a>
            {snapshot.attemptedAt > 0 && <span>{` · 最近检查 ${dateTime.format(snapshot.attemptedAt)}（北京时间）`}</span>}
          </caption>
          <thead>
            <tr>
              <th scope="col">产品</th>
              <th scope="col">税则号</th>
              <th scope="col">基础税率</th>
              <th scope="col">其他关税与税费</th>
              <th scope="col">最近核对</th>
              <th scope="col">站内提醒</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => {
              const rate = snapshot.rows.find(row => row.id === product.id)
              const measures = rate?.measures && [...new Map(rate.measures.map(measure =>
                [JSON.stringify([measure.code, measure.label, measure.rate, measure.conditional, measure.period]), measure],
              )).values()]
              const followed = typeof watches[`${market}:${product.id}`] === "number"
              return (
                <tr key={product.id}>
                  <th scope="row">{product.name}</th>
                  <td><a href={tariffSource(market, product)} target="_blank" rel="noreferrer">{tariffCode(market, product)}</a></td>
                  <td>
                    {rate?.rate ?? (query.isPending ? "读取中" : "待核对")}
                    {market === "GB" && product.id === "steel" && rate?.rate && <small className="fx-tariff-period">配额外税率</small>}
                  </td>
                  <td>
                    {measures === undefined
                      ? <a href={tariffSource(market, product)} target="_blank" rel="noreferrer">待核对 · 官方税则</a>
                      : measures.length > 0
                        ? (
                            <ul className="fx-tariff-measures">
                              {measures.map((measure, index) => (
                                <li key={`${measure.code ?? measure.label}:${index}`}>
                                  <a href={measure.source ?? tariffSource(market, product)} target="_blank" rel="noreferrer">
                                    {localizedMeasures[measure.label] ?? measure.label}
                                    {measure.code && market === "US" ? `（${measure.code}）` : ""}
                                  </a>
                                  {" "}
                                  <strong>{measure.rate}</strong>
                                  {measure.conditional && <span className="fx-warning"> · 有条件</span>}
                                  {measure.period && <small className="fx-tariff-period">{measure.period}</small>}
                                </li>
                              ))}
                            </ul>
                          )
                        : <span>本次官方查询未列其他税费措施</span>}
                    {rate?.measuresStale && rate.measures !== undefined && <small className="fx-warning fx-tariff-period">其他措施暂未更新 · 显示上次数据</small>}
                  </td>
                  <td>
                    {rate?.checkedAt ? (rate.baseline ? new Date(rate.checkedAt).toISOString().slice(0, 10) : dateTime.format(rate.checkedAt)) : "—"}
                    {rate?.stale && rate.rate && <span className="fx-warning"> · 上次数据</span>}
                  </td>
                  <td><button type="button" className="refresh-button" aria-pressed={followed} aria-label={`${followed ? "取消关注" : "关注"}${product.name}`} onClick={() => toggle(product)}>{followed ? "已关注" : "关注"}</button></td>
                </tr>
              )
            })}
            {!products.length && <tr><td colSpan={6}>没有匹配的产品或税号。</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="fx-tariff-changes" aria-live="polite">
        <h3>已关注产品的税费变动</h3>
        {changes.length
          ? (
              <ul>
                {changes.map((change) => {
                  const product = tariffProducts.find(item => item.id === change.product)!
                  return (
                    <li key={`${change.market}:${change.product}:${change.kind ?? "base"}:${change.detectedAt}`}>
                      <a href={tariffSource(change.market, product)} target="_blank" rel="noreferrer">{product.name}</a>
                      {` · ${tariffMarkets[change.market].label} · ${change.kind === "measures" ? "其他税费措施" : "基础税率"} · ${change.previous} → ${change.current} · 检测于 ${dateTime.format(change.detectedAt)}（北京时间）`}
                    </li>
                  )
                })}
              </ul>
            )
          : <p className="fx-note">暂无已关注产品的税费变动。关注记录保存在此浏览器，打开本页时自动检查。</p>}
      </div>
    </section>
  )
}
