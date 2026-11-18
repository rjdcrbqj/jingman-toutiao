import { Link } from "@tanstack/react-router"
import { useEffect, useMemo, useState } from "react"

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
}
interface Filter {
  field: number
  operator: string
  value: string
}

const pageSize = 30
const emptyFilter: Filter = { field: 0, operator: "contains", value: "" }
const labels: Record<Board, string> = { best: "家居全层级畅销榜", new: "家居新品榜 Top 100" }
const endpoint = "/api/amazon-rankings"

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
  if (actual == null || actual === "") return false
  const normalized = String(actual).toLowerCase()
  if (operator === "contains") return normalized.includes(target)
  if (operator === "equals") return normalized === target || (normalized.startsWith(`${target}t`) && /^\d{4}-\d{2}-\d{2}$/.test(target))
  if (typeof actual === "number") return Number.isFinite(Number(target)) && (operator === "min" ? actual >= Number(target) : actual <= Number(target))
  if (!/^\d{4}-\d{2}-\d{2}/.test(normalized) || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return false
  return operator === "min" ? normalized.slice(0, 10) >= target : normalized.slice(0, 10) <= target
}

export function AmazonRankings() {
  const [snapshots, setSnapshots] = useState<Snapshot[]>()
  const [selected, setSelected] = useState("")
  const [board, setBoard] = useState<Board>("best")
  const [data, setData] = useState<BoardData>()
  const [error, setError] = useState("")
  const [retry, setRetry] = useState(0)
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<Filter[]>([])
  const [page, setPage] = useState(0)
  const [detail, setDetail] = useState<Value[]>()
  const snapshot = snapshots?.find(item => item.id === selected)
  const asset = `${endpoint}?id=${selected}&file=${board}`

  useEffect(() => {
    const controller = new AbortController()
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
      && filters.every(filter => matches(row[filter.field], filter))) ?? []
  }, [data, filters, query])
  const pages = Math.max(1, Math.ceil(visible.length / pageSize))

  function switchBoard(next: Board, id: string) {
    if (next === board && id === selected) return
    setBoard(next)
    setSelected(id)
    setData(undefined)
    setError("")
    setPage(0)
    setFilters([])
    setQuery("")
    setDetail(undefined)
  }

  function updateFilter(index: number, change: Partial<Filter>) {
    setPage(0)
    setFilters(filters.map((filter, key) => key === index ? { ...filter, ...change } : filter))
  }

  return (
    <main className="commerce-directory amazon-rankings" id="news-content" tabIndex={-1}>
      <Link to="/product-research" className="amazon-back">← 选品分析</Link>
      <div className="commerce-platforms" role="group" aria-label="切换榜单">
        {(Object.keys(labels) as Board[]).map(key => <button key={key} type="button" className={key === board ? "active" : ""} aria-pressed={board === key} onClick={() => switchBoard(key, selected)}>{labels[key]}</button>)}
      </div>
      <section className="portal-panel amazon-controls" aria-label="榜单筛选">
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
        </div>
        {data && (
          <details className="amazon-filters">
            <summary>
              组合筛选
              {filters.length ? `（${filters.length} 条）` : ""}
            </summary>
            {filters.map((filter, index) => (
              <div className="amazon-toolbar" key={index}>
                <select aria-label={`筛选字段 ${index + 1}`} value={filter.field} onChange={event => updateFilter(index, { field: Number(event.target.value) })}>
                  {data.columns.map((column, key) => <option key={key} value={key}>{column}</option>)}
                </select>
                <select aria-label={`匹配方式 ${index + 1}`} value={filter.operator} onChange={event => updateFilter(index, { operator: event.target.value })}>
                  <option value="contains">包含</option>
                  <option value="equals">等于</option>
                  <option value="min">大于等于</option>
                  <option value="max">小于等于</option>
                  <option value="empty">为空</option>
                </select>
                {filter.operator !== "empty" && <input aria-label={`筛选值 ${index + 1}`} placeholder="数值、文字或 YYYY-MM-DD" value={filter.value} onChange={event => updateFilter(index, { value: event.target.value })} />}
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
            <div className="amazon-toolbar">
              <button className="refresh-button" type="button" onClick={() => setFilters([...filters, { ...emptyFilter }])}>添加条件</button>
              {filters.length > 0 && (
                <button
                  className="refresh-button"
                  type="button"
                  onClick={() => {
                    setFilters([])
                    setPage(0)
                  }}
                >
                  清空条件
                </button>
              )}
            </div>
          </details>
        )}
        <p role="status">
          {data ? `显示 ${visible.length.toLocaleString("zh-CN")} / ${data.rows.length.toLocaleString("zh-CN")} 条排名` : ""}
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
                  <th>完整类目路径</th>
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
                    <td>{row[0]}</td>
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
