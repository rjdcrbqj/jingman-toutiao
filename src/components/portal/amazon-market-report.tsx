import { useEffect, useRef, useState } from "react"
import type { CategoryNode } from "@shared/amazon-market-report"

interface Request extends CategoryNode {
  snapshot: string
  board: "best" | "new"
}
interface Report {
  markdown: string
  generatedDay: string
  analysisAvailable: boolean
}

function MarkdownPreview({ markdown }: { markdown: string }) {
  function inline(value: string) {
    return value.split(/(\[[^\]]+\]\(https:\/\/[^\s)]+\))/g).map((part, index) => {
      const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part)
      return link ? <a key={index} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a> : part.replace(/\\([!|[\]*_`\\])/g, "$1").replace(/&(?:amp|lt|gt);/g, entity => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">" })[entity]!)
    })
  }
  const lines = markdown.split("\n")
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    if (line.startsWith("| ") && lines[i + 1]?.startsWith("| ---")) {
      const cells = (row: string) => row.slice(2, -2).split(/(?<!\\) \| /)
      const header = cells(line)
      const rows: string[][] = []
      i += 2
      while (lines[i]?.startsWith("| ")) rows.push(cells(lines[i++]))
      i--
      blocks.push(
        <div className="amazon-report-table" key={i}>
          <table>
            <thead><tr>{header.map((value, index) => <th key={index}>{inline(value)}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{inline(value)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
    } else if (line.startsWith("### ")) {
      blocks.push(<h4 key={i}>{inline(line.slice(4))}</h4>)
    } else if (line.startsWith("## ")) {
      blocks.push(<h3 key={i}>{inline(line.slice(3))}</h3>)
    } else if (!line.startsWith("# ")) {
      blocks.push(<p key={i}>{inline(line.startsWith("- ") ? line.slice(2) : line)}</p>)
    }
  }
  return <div>{blocks}</div>
}

export function AmazonMarketReport({ request, close }: { request: Request, close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const { snapshot, board, path, node } = request

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/amazon-rankings/market-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot, board, path, node }),
      signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json()
      if (!response.ok) {
        const message = typeof body.message === "string" ? body.message : body.statusMessage
        throw new Error(typeof message === "string" && /[\u4E00-\u9FFF]/.test(message) ? message : "报告暂时无法生成，请稍后重试。")
      }
      if (typeof body.markdown !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.generatedDay)) throw new Error("报告返回格式无效。")
      if (!controller.signal.aborted) setReport(body as Report)
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(reason instanceof Error && /[\u4E00-\u9FFF]/.test(reason.message) ? reason.message : "报告暂时无法生成，请稍后重试。")
    })
    return () => controller.abort()
  }, [attempt, board, node, path, snapshot])

  function download() {
    if (!report) return
    const label = path.split(" → ").at(-1)!.replace(/[<>:"/\\|?*]/g, "_")
    const url = URL.createObjectURL(new Blob([report.markdown], { type: "text/markdown;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `市场调研报告_${label}_US_${report.generatedDay}.md`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <dialog ref={dialog} className="amazon-detail amazon-market-report portal-panel" aria-labelledby="market-report-title" onClose={close}>
      <div className="amazon-toolbar">
        <h2 id="market-report-title">
          {path.split(" → ").at(-1)}
          {" "}
          市场调研报告
        </h2>
        <form method="dialog"><button className="refresh-button" type="submit">关闭</button></form>
      </div>
      {error
        ? (
            <>
              <p role="alert">{error}</p>
              <button
                type="button"
                className="refresh-button"
                onClick={() => {
                  setError("")
                  setAttempt(attempt + 1)
                }}
              >
                重试
              </button>
            </>
          )
        : report
          ? (
              <>
                <button type="button" className="refresh-button amazon-filter-export" onClick={download}>下载 Markdown</button>
                {!report.analysisAvailable && <p role="status">综合分析暂不可用，报告已包含本次获取的市场数据。</p>}
                <MarkdownPreview markdown={report.markdown} />
              </>
            )
          : <p role="status">正在查询类目、关键词和评论，并生成报告…</p>}
    </dialog>
  )
}
