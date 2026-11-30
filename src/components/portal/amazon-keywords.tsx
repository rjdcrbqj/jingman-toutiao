import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { amazonKeywordLimit, amazonKeywordSource } from "@shared/amazon-keywords"
import type { AmazonKeywordSnapshot } from "@shared/amazon-keywords"
import "./exchange.css"

const readKey = "jingman.amz123-keywords.read"
const pageSize = 50

export function useAmazonKeywords() {
  return useQuery({
    queryKey: ["amz123-keywords", "US"],
    queryFn: async ({ signal }): Promise<AmazonKeywordSnapshot> => {
      const response = await fetch("/api/amazon-rankings/amz123-keywords", { signal })
      if (!response.ok) throw new Error("AMZ123 榜单暂时无法加载")
      return response.json()
    },
    staleTime: 30 * 60_000,
    refetchInterval: 30 * 60_000,
  })
}

export function AmazonKeywordDigest({ data, open, onOpen }: { data: AmazonKeywordSnapshot, open: boolean, onOpen: () => void }) {
  const [read, setRead] = useState(() => {
    try {
      return localStorage.getItem(readKey)
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (!open || data.stale) return
    try {
      localStorage.setItem(readKey, data.updated)
    } catch {}
    setRead(data.updated)
  }, [open, data.updated, data.stale])
  return (
    <section className="portal-panel amazon-controls" aria-label="AMZ123 每周高频单词">
      <div className="amazon-keyword-controls">
        <strong>
          {!data.stale && read !== data.updated ? "本周更新 · " : ""}
          美国站每周高频单词
        </strong>
        {data.words.map(({ word, count }) => (
          <span key={word}>
            {word}
            {" "}
            ·
            {" "}
            {count}
            {" "}
            条
          </span>
        ))}
        {!open && <button type="button" className="refresh-button" onClick={onOpen}>查看搜索词排名</button>}
      </div>
      <p className="amazon-storage">
        {data.stale ? "暂显示上次成功同步的榜单 · " : ""}
        AMZ123 更新于
        {data.updated.slice(0, 10)}
        {" "}
        · 按美国站前
        {(data.digestSize ?? amazonKeywordLimit).toLocaleString("en-US")}
        {" "}
        条搜索词统计，单条内去重并过滤常用虚词
      </p>
    </section>
  )
}

export function AmazonKeywordRanking({ data, failed, retry }: { data?: AmazonKeywordSnapshot, failed: boolean, retry: () => void }) {
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const [exportMessage, setExportMessage] = useState("")
  const [exporting, setExporting] = useState(false)
  const query = search.trim().toLowerCase()
  const rows = data?.rows.filter(({ term, translation }) =>
    term.toLowerCase().includes(query) || translation?.toLowerCase().includes(query)) ?? []

  async function exportRankings() {
    if (!data) return
    setExporting(true)
    setExportMessage("")
    try {
      const { keywordWorkbook } = await import("./amazon-ranking-export")
      const bytes = keywordWorkbook(data)
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }))
      const link = document.createElement("a")
      link.href = url
      link.download = `AMZ123-美国站-${data.updated.slice(0, 10)}.xlsx`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setExportMessage("Excel 生成失败，请重试。")
    } finally {
      setExporting(false)
    }
  }
  return (
    <section className="fx-tools" aria-label="AMZ123 美国站搜索词排名">
      <div className="portal-panel amazon-controls">
        <div className="amazon-keyword-controls">
          <label className="fx-field">
            搜索词
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(0)
              }}
            />
          </label>
          {data && <button type="button" className="refresh-button" disabled={exporting} onClick={() => void exportRankings()}>导出 Excel（全部排名）</button>}
          <a href={amazonKeywordSource} target="_blank" rel="noreferrer">查看 AMZ123 原榜 ↗</a>
        </div>
        {exportMessage && <p role="alert">{exportMessage}</p>}
        {data && <p>{`共 ${data.rows.length.toLocaleString("en-US")} 条排名${data.digestSize ? " · 已归档" : " · 公开榜单"}`}</p>}
        {!data && <p role="status">{failed ? "AMZ123 榜单暂时无法加载。" : "正在加载 AMZ123 榜单…"}</p>}
        {!data && failed && <button type="button" className="refresh-button" onClick={retry}>重试</button>}
      </div>
      {!!data && (
        <>
          <div className="fx-table-wrap" tabIndex={0} aria-label="搜索词排名表">
            <table className="fx-table">
              <thead>
                <tr>
                  <th scope="col">原文搜索词</th>
                  <th scope="col">中文对照</th>
                  <th scope="col">本周排名</th>
                  <th scope="col">上周排名</th>
                  <th scope="col">排名变化</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * pageSize, (page + 1) * pageSize).map(({ term, translation, rank, previousRank }) => {
                  const change = previousRank === null ? null : previousRank - rank
                  return (
                    <tr key={rank}>
                      <th scope="row">{term}</th>
                      <td>{translation ?? "—"}</td>
                      <td>{rank}</td>
                      <td>{previousRank ?? "—"}</td>
                      <td>{change === null ? "新上榜" : change === 0 ? "持平" : change > 0 ? `↑ ${change}` : `↓ ${-change}`}</td>
                    </tr>
                  )
                })}
                {!rows.length && <tr><td colSpan={5}>没有匹配的搜索词。</td></tr>}
              </tbody>
            </table>
          </div>
          {rows.length > pageSize && (
            <nav className="amazon-pagination" aria-label="搜索词排名分页">
              <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</button>
              <span>
                {page + 1}
                {" "}
                /
                {" "}
                {Math.ceil(rows.length / pageSize)}
              </span>
              <button type="button" disabled={(page + 1) * pageSize >= rows.length} onClick={() => setPage(page + 1)}>下一页</button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
