import { Link } from "@tanstack/react-router"
import { useEffect, useMemo, useState } from "react"
import { matchesFulfillment } from "@shared/amazon-fulfillment"
import { categoryNodes } from "@shared/amazon-market-report"
import type { CategoryNode } from "@shared/amazon-market-report"
import { AmazonKeywordDigest, AmazonKeywordRanking, useAmazonKeywords } from "./amazon-keywords"
import { AmazonMarketReport } from "./amazon-market-report"

type Board = "best" | "new"
type Value = string | number | null
interface BoardData {
  columns: string[]
  rows: Value[][]
}
interface Snapshot {
  id: string
  day: string
  collected: string
  best_count: number
  new_count: number
  issues: number
  best_name: string
}
interface StorageStatus {
  usedBytes: number
  limitBytes: number
  warningPercent: number
  warning: boolean
}
interface Filter {
  field: number
  operator: string
  value: string
}

const pageSize = 30
const historicalLabels: Record<Board, string> = { best: "家居全层级畅销榜", new: "家居新品榜 Top 100" }
const categoryLabels: Record<Board, string> = { best: "三级类目畅销榜", new: "三级类目新品榜" }
const endpoint = "/api/amazon-rankings"

const quickFields = [
  { name: "完整类目路径", label: "产品类目", kind: "category" },
  { name: "美元价格", label: "价格（USD）", kind: "range", step: "0.01" },
  { name: "评分（满分5）", label: "最低评分", kind: "number", step: "0.1", limit: 5, hint: "如 4.3" },
  { name: "评价数", label: "最少评价数", kind: "number", step: "1", hint: "如 500" },
  { name: "上架日期（见核对状态）", label: "上架日期起", kind: "date" },
  { name: "FBA尺寸档位", label: "FBA 尺寸档位", kind: "size" },
  { name: "配送方式（插件）", label: "配送方式", kind: "fulfillment" },
] as const

const sizeOptions = [
  ["standard", "大号标准及以下"],
  ["small", "小号标准"],
  ["large", "大号标准"],
  ["oversize", "超出大号标准"],
  ["unknown", "暂无档位"],
] as const

const fulfillmentOptions = [
  ["fba", "FBA"],
  ["fbm", "FBM"],
  ["amz", "亚马逊自营"],
] as const

function fieldGroup(name: string) {
  if (name.startsWith("COSMO")) return "COSMO 语义"
  if (/卖家精灵|插件|估算|购买量/.test(name)) return "卖家精灵"
  if (/尺寸|重量|包装|FBA/.test(name)) return "尺寸与包装"
  if (/初筛|画像|线索|排除/.test(name)) return "选品标签"
  if (/来源|核对|详情页|采集时间|链接|官网榜单|类目ID/.test(name)) return "来源与核验"
  return "商品与排名"
}

function hasValueOptions(name: string) {
  return /^(?:带电|带磁|医疗用途|婴幼儿|孕妇|宠物|季节款|通用款|节日款|复购款|开发)初筛$/.test(name) || name === "尺寸门槛" || name === "FBA尺寸档位"
}

function FieldPicker({ columns, close, choose }: { columns: string[], close: () => void, choose: (field: number) => void }) {
  const [search, setSearch] = useState("")
  const groups = new Map<string, { label: string, index: number }[]>()
  columns.forEach((label, index) => {
    if (!label.toLowerCase().includes(search.trim().toLowerCase())) return
    const group = fieldGroup(label)
    const matches = groups.get(group) ?? []
    groups.set(group, [...matches, { label, index }])
  })
  const ordered = ["商品与排名", "尺寸与包装", "选品标签", "COSMO 语义", "卖家精灵", "来源与核验"]

  return (
    <dialog
      className="amazon-detail amazon-field-picker portal-panel"
      aria-labelledby="amazon-field-heading"
      onClose={close}
      ref={(element) => {
        if (element && !element.open) {
          element.showModal()
          element.querySelector("input")?.focus()
        }
      }}
    >
      <div className="amazon-toolbar">
        <h2 id="amazon-field-heading">选择筛选字段</h2>
        <form method="dialog"><button type="submit" className="refresh-button">关闭</button></form>
      </div>
      <div className="amazon-toolbar amazon-field-search">
        <input type="search" aria-label="搜索筛选字段" placeholder="搜索字段，如 包装、带磁、COSMO" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      {groups.size === 0 && <p>没有找到匹配的字段。</p>}
      {ordered.map((group) => {
        const fields = groups.get(group)
        if (!fields) return null
        return (
          <section key={group} className="amazon-field-group">
            <h3>{group}</h3>
            <div>
              {fields.map(({ label, index }) => <button type="button" className="refresh-button" key={index} onClick={() => choose(index)}>{label}</button>)}
            </div>
          </section>
        )
      })}
    </dialog>
  )
}

function QuickFilters({ columns, rows, values, update, categoryTop3, reportButton }: { columns: string[], rows: Value[][], values: Filter[], update: (filter: Filter) => void, categoryTop3: boolean, reportButton: React.ReactNode }) {
  const categories = new Set<string>()
  for (const row of rows) {
    const category = String(row[0] ?? "").split(" → ").slice(0, categoryTop3 ? 3 : 2)
    if (category.length > 1) categories.add(category.join(" → "))
  }

  return (
    <div className="amazon-quick-filters" role="group" aria-label="常用筛选">
      {quickFields.map((item) => {
        const label = item.kind === "category" && categoryTop3 ? "Amazon 三级类目" : item.label
        const field = columns.indexOf(item.name)
        if (field === -1 || (item.kind === "category" && !categories.size)) return null
        const value = (operator: string) => values.find(filter => filter.field === field && filter.operator === operator)?.value ?? ""
        const input = (operator: string, label: string, type: string, placeholder?: string) => (
          <input
            aria-label={label}
            type={type}
            value={value(operator)}
            placeholder={placeholder}
            min={type === "number" ? 0 : undefined}
            max={"limit" in item ? item.limit : undefined}
            step={"step" in item ? item.step : undefined}
            onChange={event => update({ field, operator, value: event.target.value })}
          />
        )
        return (
          <div key={item.name} className="amazon-quick-field">
            <span>{label}</span>
            {item.kind === "category"
              ? (
                  <>
                    <select aria-label={label} value={value("category")} onChange={event => update({ field, operator: "category", value: event.target.value })}>
                      <option value="">全部类目</option>
                      {[...categories].sort().map(path => <option key={path} value={path}>{path.split(" → ").slice(1).join(" → ")}</option>)}
                    </select>
                    {reportButton}
                  </>
                )
              : item.kind === "size" || item.kind === "fulfillment"
                ? (
                    <select aria-label={item.label} value={value(item.kind)} onChange={event => update({ field, operator: item.kind, value: event.target.value })}>
                      <option value="">{item.kind === "size" ? "任何档位" : "全部配送方式"}</option>
                      {(item.kind === "size" ? sizeOptions : fulfillmentOptions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                    </select>
                  )
                : item.kind === "range"
                  ? (
                      <div className="amazon-price-range">
                        {input("min", "最低价格", "number", "最低")}
                        <span aria-hidden="true">–</span>
                        {input("max", "最高价格", "number", "最高")}
                      </div>
                    )
                  : item.kind === "date" ? input("min", item.label, "date") : input("min", item.label, "number", item.hint)}
          </div>
        )
      })}
    </div>
  )
}

function sourceUrl(value: Value) {
  try {
    const url = new URL(String(value))
    return url.protocol === "https:" && /(?:^|\.)(?:amazon\.com|ssl-images-amazon\.com|media-amazon\.com)$/.test(url.hostname) ? url.href : undefined
  } catch {
    return undefined
  }
}

function matches(actual: Value, { value, operator }: Filter) {
  if (operator === "empty") return actual == null || actual === ""
  const target = value.trim().toLowerCase()
  if (!target) return true
  if (operator === "fulfillment") return matchesFulfillment(actual, target)
  if (operator === "size") {
    if (actual == null || actual === "") return target === "unknown"
    const small = String(actual) === "小号标准"
    const large = String(actual) === "大号标准"
    if (target === "standard") return small || large
    if (target === "small") return small
    if (target === "large") return large
    return target === "oversize" && /^(?:超过|超出)大号标准$/.test(String(actual))
  }
  if (actual == null || actual === "") return false
  const normalized = String(actual).toLowerCase()
  if (operator === "category") return normalized === target || normalized.startsWith(`${target} → `)
  if (operator === "contains") return normalized.includes(target)
  if (operator === "equals") return normalized === target || (normalized.startsWith(`${target}t`) && /^\d{4}-\d{2}-\d{2}$/.test(target))
  if (typeof actual === "number") return Number.isFinite(Number(target)) && (operator === "min" ? actual >= Number(target) : actual <= Number(target))
  if (!/^\d{4}-\d{2}-\d{2}/.test(normalized) || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return false
  return operator === "min" ? normalized.slice(0, 10) >= target : normalized.slice(0, 10) <= target
}

export function AmazonRankings() {
  const [snapshots, setSnapshots] = useState<Snapshot[]>()
  const [storage, setStorage] = useState<StorageStatus>()
  const [selected, setSelected] = useState("")
  const [showKeywords, setShowKeywords] = useState(false)
  const keywordQuery = useAmazonKeywords()
  const [board, setBoard] = useState<Board>("best")
  const [data, setData] = useState<BoardData>()
  const [error, setError] = useState("")
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState("")
  const [retry, setRetry] = useState(0)
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<Filter[]>([])
  const [quick, setQuick] = useState<Filter[]>([])
  const [picker, setPicker] = useState<number>()
  const activeCount = filters.filter(filter => filter.operator === "empty" || filter.value.trim()).length + quick.length
  const [page, setPage] = useState(0)
  const [detail, setDetail] = useState<Value[]>()
  const [reportNode, setReportNode] = useState("")
  const [research, setResearch] = useState<(CategoryNode & { snapshot: string, board: Board })>()
  const selectedCategory = quick.find(filter => filter.operator === "category")?.value
  const reportOptions = useMemo(() => data && selectedCategory ? categoryNodes(data).filter(item => item.path === selectedCategory) : [], [data, selectedCategory])
  const chosenNode = reportOptions.length === 1 ? reportOptions[0] : reportOptions.find(item => item.node === reportNode)
  const snapshot = snapshots?.find(item => item.id === selected)
  const categoryTop3 = snapshot?.best_name.startsWith("Amazon美国站家居三级类目") ?? false
  const labels = categoryTop3 ? categoryLabels : historicalLabels
  const asset = `${endpoint}?id=${selected}&file=${board}`

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${endpoint}/storage`, { signal: controller.signal })
      .then(async (response) => {
        if (response.ok) setStorage(await response.json() as StorageStatus)
      })
      .catch(() => { /* History remains available when capacity could not be read. */ })
    fetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Snapshot list request failed")
        const result = await response.json() as Snapshot[]
        setSnapshots(result)
        setSelected(value => result.some(item => item.id === value) ? value : (result[0]?.id ?? ""))
        setError("")
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("榜单日期暂时无法加载。")
      })
    return () => controller.abort()
  }, [retry])

  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    fetch(`${asset}.json`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || !response.body) throw new Error("Snapshot file request failed")
        const body = response.body.pipeThrough(new DecompressionStream("gzip"))
        const result = await new Response(body).json() as BoardData
        setData(result)
        setError("")
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("榜单暂时无法加载。")
      })
    return () => controller.abort()
  }, [asset, retry, selected])

  const visible = useMemo(() => {
    const search = query.trim().toLowerCase()
    return data?.rows.filter(row => (!search || [row[0], row[2], row[3]].some(value => String(value ?? "").toLowerCase().includes(search)))
      && quick.every(filter => matches(row[filter.field], filter))
      && filters.every(filter => matches(row[filter.field], filter))) ?? []
  }, [data, filters, query, quick])
  const pages = Math.max(1, Math.ceil(visible.length / pageSize))
  const valueOptions = useMemo(() => {
    const options = new Map<number, string[]>()
    data?.columns.forEach((column, index) => {
      if (!hasValueOptions(column)) return
      const values = new Set(data.rows.map(row => String(row[index] ?? "")).filter(Boolean))
      options.set(index, [...values].sort())
    })
    return options
  }, [data])

  function switchBoard(next: Board, id: string) {
    if (next === board && id === selected) return
    setBoard(next)
    setSelected(id)
    setData(undefined)
    setError("")
    setExportError("")
    setPage(0)
    setFilters([])
    setQuick([])
    setReportNode("")
    setPicker(undefined)
    setQuery("")
    setDetail(undefined)
  }

  function updateFilter(index: number, change: Partial<Filter>) {
    setPage(0)
    setFilters(filters.map((filter, key) => key === index ? { ...filter, ...change } : filter))
  }

  function updateQuick(filter: Filter) {
    if (filter.operator === "category") setReportNode("")
    setPage(0)
    setQuick((values) => {
      const rest = values.filter(item => item.field !== filter.field || item.operator !== filter.operator)
      return filter.value ? [...rest, filter] : rest
    })
  }

  function selectField(field: number) {
    if (picker === undefined) return
    const column = data?.columns[field] ?? ""
    const ordered = column.startsWith("上架日期（") || data?.rows.some(row => typeof row[field] === "number")
    const operator = valueOptions.has(field) ? "equals" : ordered ? "min" : "contains"
    const filter = { field, operator, value: "" }
    setFilters(values => picker < 0 ? [...values, filter] : values.map((item, index) => index === picker ? filter : item))
    setPage(0)
    setPicker(undefined)
  }

  function clearFilters() {
    setFilters([])
    setQuick([])
    setReportNode("")
    setQuery("")
    setPage(0)
  }

  async function downloadFiltered() {
    if (!data || !snapshot || !visible.length || exporting) return
    setExporting(true)
    setExportError("")
    try {
      const { filteredWorkbook } = await import("./amazon-ranking-export")
      const workbook = await filteredWorkbook(`${asset}.xlsx`, data.columns, data.rows, visible)
      const url = URL.createObjectURL(new Blob([workbook.slice().buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }))
      const download = document.createElement("a")
      download.href = url
      download.download = `Amazon${labels[board]}_筛选结果_${snapshot.day}_${visible.length}条.xlsx`
      download.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 15000)
    } catch (error) {
      setExportError(error instanceof Error && /[\u4E00-\u9FFF]/.test(error.message) ? error.message : "生成筛选结果失败，请重试。")
    } finally {
      setExporting(false)
    }
  }

  const navigation = (
    <>
      <Link to="/product-research" className="amazon-back">← 选品分析</Link>
      <div className="commerce-platforms" role="group" aria-label="切换榜单">
        {(Object.keys(labels) as Board[]).map(key => (
          <button
            key={key}
            type="button"
            className={!showKeywords && key === board ? "active" : ""}
            aria-pressed={!showKeywords && board === key}
            onClick={() => {
              setShowKeywords(false)
              switchBoard(key, selected)
            }}
          >
            {labels[key]}
          </button>
        ))}
        <button type="button" className={showKeywords ? "active" : ""} aria-pressed={showKeywords} onClick={() => setShowKeywords(true)}>AMZ123 搜索词排名</button>
      </div>
      {keywordQuery.data && <AmazonKeywordDigest data={keywordQuery.data} open={showKeywords} onOpen={() => setShowKeywords(true)} />}
    </>
  )

  if (showKeywords) {
    return (
      <main className="commerce-directory amazon-rankings" id="news-content" tabIndex={-1}>
        {navigation}
        <AmazonKeywordRanking data={keywordQuery.data} failed={keywordQuery.isError} retry={() => void keywordQuery.refetch()} />
      </main>
    )
  }

  return (
    <main className="commerce-directory amazon-rankings" id="news-content" tabIndex={-1}>
      {navigation}
      <section className="portal-panel amazon-controls" aria-label="榜单筛选">
        {storage && (
          <div className={storage.warning ? "amazon-storage amazon-storage-warning" : "amazon-storage"} role={storage.warning ? "alert" : undefined}>
            {storage.warning ? `存储已达 ${storage.warningPercent}%，请安排扩容或迁移历史榜单。` : "榜单历史长期保留"}
            {" · "}
            {`已用 ${(storage.usedBytes / 1_000_000).toFixed(1)} / ${storage.limitBytes / 1_000_000} MB（${Math.floor(storage.usedBytes / storage.limitBytes * 1000) / 10}%）`}
          </div>
        )}
        <div className="amazon-toolbar">
          <label>
            榜单日期
            <select value={selected} disabled={!snapshots?.length} onChange={event => switchBoard(board, event.target.value)}>{snapshots?.map(item => <option key={item.id} value={item.id}>{item.day}</option>)}</select>
          </label>
          <label>
            搜索商品
            <input
              type="search"
              placeholder="商品标题、ASIN 或类目"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(0)
              }}
            />
          </label>
          {snapshot && (
            <a className="refresh-button" href={`${asset}.xlsx`}>
              下载
              {board === "best" ? "畅销榜" : "新品榜"}
              {" "}
              Excel（含图）
            </a>
          )}
          <button className="refresh-button amazon-filter-export" type="button" disabled={!visible.length || exporting} onClick={() => void downloadFiltered()}>
            {exporting ? "正在生成含图 Excel…" : "下载筛选结果"}
          </button>
        </div>
        {exportError && <p role="alert">{exportError}</p>}
        {data && (
          <>
            <QuickFilters
              columns={data.columns}
              rows={data.rows}
              values={quick}
              update={updateQuick}
              categoryTop3={categoryTop3}
              reportButton={categoryTop3 && (
                <>
                  {reportOptions.length > 1 && (
                    <select aria-label="Amazon 类目编号" value={reportNode} onChange={event => setReportNode(event.target.value)}>
                      <option value="">选择类目编号</option>
                      {reportOptions.map(item => <option key={item.node} value={item.node}>{item.node}</option>)}
                    </select>
                  )}
                  <button
                    className="refresh-button amazon-filter-export"
                    type="button"
                    disabled={!chosenNode}
                    onClick={() => {
                      if (chosenNode) setResearch({ ...chosenNode, snapshot: selected, board })
                    }}
                  >
                    生成市场调研报告
                  </button>
                </>
              )}
            />
            {research && <AmazonMarketReport request={research} close={() => setResearch(undefined)} />}
            {filters.map((filter, index) => (
              <div className="amazon-toolbar amazon-filter-row" key={index}>
                <button aria-label={`更换筛选字段 ${index + 1}`} className="refresh-button" type="button" onClick={() => setPicker(index)}>{data.columns[filter.field]}</button>
                <select aria-label={`匹配方式 ${index + 1}`} value={filter.operator} onChange={event => updateFilter(index, { operator: event.target.value })}>
                  <option value="contains">包含</option>
                  <option value="equals">等于</option>
                  <option value="min">大于等于</option>
                  <option value="max">小于等于</option>
                  <option value="empty">为空</option>
                </select>
                {filter.operator === "equals" && valueOptions.has(filter.field)
                  ? (
                      <select aria-label={`筛选值 ${index + 1}`} value={filter.value} onChange={event => updateFilter(index, { value: event.target.value })}>
                        <option value="">请选择</option>
                        {valueOptions.get(filter.field)?.map(value => <option key={value} value={value}>{value}</option>)}
                      </select>
                    )
                  : filter.operator !== "empty" && (
                    <input
                      aria-label={`筛选值 ${index + 1}`}
                      placeholder="输入筛选值"
                      value={filter.value}
                      type={data.columns[filter.field]?.startsWith("上架日期（") && filter.operator !== "contains" ? "date" : "text"}
                      inputMode={data.rows.some(row => typeof row[filter.field] === "number") && (filter.operator === "min" || filter.operator === "max") ? "decimal" : undefined}
                      onChange={event => updateFilter(index, { value: event.target.value })}
                    />
                  )}
                <button
                  className="refresh-button"
                  type="button"
                  onClick={() => {
                    setFilters(filters.filter((_, key) => key !== index))
                    setPage(0)
                  }}
                >
                  移除
                </button>
              </div>
            ))}
            <div className="amazon-toolbar amazon-filter-actions">
              <button className="refresh-button" type="button" onClick={() => setPicker(-1)}>添加高级条件</button>
              {(activeCount > 0 || filters.length > 0 || query) && <button className="refresh-button" type="button" onClick={clearFilters}>清空筛选</button>}
            </div>
          </>
        )}
        <p role="status">
          {data ? `显示 ${visible.length.toLocaleString("zh-CN")} / ${data.rows.length.toLocaleString("zh-CN")} 条排名` : ""}
          {activeCount ? ` · ${activeCount} 条筛选条件` : ""}
          {snapshot?.issues ? ` · 本次有 ${snapshot.issues} 个类目需复核` : ""}
        </p>
      </section>
      {error
        ? (
            <p role="alert">
              {error}
              {" "}
              <button type="button" className="refresh-button" onClick={() => setRetry(retry + 1)}>重试</button>
            </p>
          )
        : !data && <p>{snapshots?.length === 0 ? "暂无榜单记录。" : "正在加载榜单…"}</p>}
      {data && (
        <section className="portal-panel amazon-results" aria-label={labels[board]}>
          <div className="amazon-scroll">
            <table>
              <thead>
                <tr>
                  <th>主图</th>
                  <th>排名</th>
                  <th>商品 / ASIN</th>
                  <th>{categoryTop3 ? "Amazon 三级类目" : "完整类目路径"}</th>
                  <th>价格（USD）</th>
                  <th>评分</th>
                  <th>评价数</th>
                  <th>上架日期</th>
                  <th>资料</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(page * pageSize, (page + 1) * pageSize).map((row, index) => (
                  <tr key={page * pageSize + index}>
                    <td>{sourceUrl(row[9]) && <img width="128" height="128" src={sourceUrl(row[9])} loading="lazy" referrerPolicy="no-referrer" alt="" />}</td>
                    <td>{row[1]}</td>
                    <td>
                      <a href={sourceUrl(row[7])} target="_blank" rel="noreferrer">{row[3]}</a>
                      <small>{row[2]}</small>
                    </td>
                    <td>{categoryTop3 ? <a href={sourceUrl(row[data.columns.indexOf("官网榜单")])} target="_blank" rel="noreferrer">{row[0]}</a> : row[0]}</td>
                    <td>{row[4] ?? "—"}</td>
                    <td>{row[5] ?? "—"}</td>
                    <td>{row[6] ?? "—"}</td>
                    <td>{String(row[data.columns.findIndex(column => column.startsWith("上架日期"))] ?? "—").split("T")[0]}</td>
                    <td><button className="refresh-button" type="button" onClick={() => setDetail(row)}>详情</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length === 0 && <p className="amazon-pagination">没有匹配的商品。</p>}
          <nav className="amazon-pagination" aria-label="榜单分页">
            <button type="button" className="refresh-button" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</button>
            <span>
              {page + 1}
              {" "}
              /
              {" "}
              {pages}
            </span>
            <button type="button" className="refresh-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>下一页</button>
          </nav>
        </section>
      )}
      {picker !== undefined && data && <FieldPicker columns={data.columns} close={() => setPicker(undefined)} choose={selectField} />}
      {detail && data && <RankingDetail columns={data.columns} row={detail} close={() => setDetail(undefined)} />}
    </main>
  )
}

function RankingDetail({ columns, row, close }: { columns: string[], row: Value[], close: () => void }) {
  return (
    <dialog
      className="amazon-detail portal-panel"
      ref={(element) => {
        if (element && !element.open) element.showModal()
      }}
      onClose={close}
      aria-labelledby="amazon-detail-title"
    >
      <div className="amazon-toolbar">
        <h2 id="amazon-detail-title">{row[3]}</h2>
        <form method="dialog"><button type="submit" className="refresh-button">关闭</button></form>
      </div>
      <dl>
        {columns.map((column, index) => {
          const value = row[index]
          const url = sourceUrl(value)
          return (
            <div key={index}>
              <dt>{column}</dt>
              <dd>{url ? <a href={url} target="_blank" rel="noreferrer">{value}</a> : value ?? "—"}</dd>
            </div>
          )
        })}
      </dl>
    </dialog>
  )
}
