import { useState } from "react"
import { sources } from "@shared/sources"
import { useAccount } from "~/hooks/useAccount"

export function History() {
  const account = useAccount()
  const [deleting, setDeleting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [message, setMessage] = useState("")
  const [unconfirmed, setUnconfirmed] = useState(false)
  const remove = async (url?: string) => {
    setDeleting(true)
    setMessage("")
    setConfirmClear(false)
    const confirmed = await account.deleteHistory(url)
    setUnconfirmed(!confirmed)
    setMessage(confirmed ? "删除与最新记录列表均已确认。" : "删除结果或最新列表尚未确认，请重试读取记录。")
    setDeleting(false)
  }
  return (
    <div className="account-history">
      <p className="dialog-description">最多保留最近200条原文点击，时间为服务器记录的点击时间（北京时间）。游客浏览不上传。</p>
      <div className="account-actions">
        <button type="button" className="account-secondary" onClick={() => account.openDialog("account")}>返回我的账号</button>
        <button
          type="button"
          className="account-secondary"
          disabled={deleting || account.historyStatus === "loading"}
          onClick={() => {
            setMessage("")
            void account.loadHistory()
          }}
        >
          刷新记录
        </button>
        <button type="button" className="account-danger" disabled={deleting || !account.history.entries.length} onClick={() => setConfirmClear(true)}>清空记录</button>
      </div>
      {confirmClear && (
        <div className="account-confirm" role="group" aria-label="确认清空阅读记录">
          <p>确定清空此账号的全部阅读记录？此操作无法撤回。</p>
          <div className="account-actions">
            <button type="button" className="account-danger" onClick={() => void remove()}>确认清空</button>
            <button type="button" className="account-secondary" onClick={() => setConfirmClear(false)}>取消</button>
          </div>
        </div>
      )}
      {message && <p className={unconfirmed ? "account-error" : "account-muted"} role="status">{message}</p>}
      {(account.historyStatus === "error" || account.historyStatus === "pending") && (
        <p className="account-error" role="status">
          记录尚未完全同步，当前列表可能不是最新。
          <button type="button" onClick={() => void account.retry()}>重试同步</button>
        </p>
      )}
      {account.historyStatus === "loading" && <p className="account-muted" role="status">正在读取记录…</p>}
      {deleting && <p className="account-muted" role="status">正在删除并确认最新列表…</p>}
      {!account.history.entries.length && account.historyStatus === "synced" && <p className="account-empty">还没有阅读记录，点击资讯原文后会出现在这里。</p>}
      <ol className="account-history-list">
        {account.history.entries.slice(0, 200).map(entry => (
          <li key={entry.url}>
            <div>
              <a
                href={entry.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void account.recordReading({ sourceId: entry.sourceId, title: entry.title, url: entry.url })}
                onAuxClick={(event) => {
                  if (event.button === 1) void account.recordReading({ sourceId: entry.sourceId, title: entry.title, url: entry.url })
                }}
              >
                {entry.title}
              </a>
              <p>
                <span>
                  {sources[entry.sourceId]?.name}
                  {sources[entry.sourceId]?.title ? ` · ${sources[entry.sourceId].title}` : ""}
                </span>
                <time dateTime={new Date(entry.viewedAt).toISOString()}>{new Date(entry.viewedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}</time>
              </p>
            </div>
            <button type="button" className="account-danger" disabled={deleting} aria-label={`删除阅读记录：${entry.title}`} onClick={() => void remove(entry.url)}>删除</button>
          </li>
        ))}
      </ol>
    </div>
  )
}
