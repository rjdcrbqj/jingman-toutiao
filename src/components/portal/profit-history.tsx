import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { GoogleOAuth, ProfitDriveEntry } from "@shared/profit-drive"
import { authorizeDrive, listProfitRecords, readProfitRecord, saveProfitRecord } from "@shared/profit-drive"

function loadDriveAuthorization() {
  return new Promise<GoogleOAuth>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = "https://accounts.google.com/gsi/client"
    script.async = true
    script.onload = () => {
      const oauth = (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } }).google?.accounts?.oauth2
      if (oauth) resolve(oauth)
      else reject(new Error("Google 授权组件加载失败"))
    }
    script.onerror = () => {
      script.remove()
      reject(new Error("Google 授权组件加载失败"))
    }
    document.head.append(script)
  })
}

export function ProfitHistory({ mode, snapshot, restore }: {
  mode: "FBA" | "FBM"
  snapshot: object | null
  restore: (record: unknown) => void
}) {
  const [name, setName] = useState("")
  const [records, setRecords] = useState<ProfitDriveEntry[]>([])
  const [next, setNext] = useState<string>()
  const [listed, setListed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const config = useQuery({
    queryKey: ["profit-drive-config"],
    queryFn: async () => {
      const response = await fetch("/api/tools/profit-drive", { signal: AbortSignal.timeout(10000) })
      if (!response.ok) throw new Error("Google Drive 配置暂不可用")
      return await response.json() as { clientId: string }
    },
    staleTime: 300000,
  })
  const clientId = config.data?.clientId
  const oauth = useQuery({ queryKey: ["profit-drive-oauth"], queryFn: loadDriveAuthorization, enabled: !!clientId, staleTime: Infinity, retry: 1 })

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError("")
    setNotice("")
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : "操作失败，请重试")
    } finally {
      setBusy(false)
    }
  }

  async function list(pageToken?: string) {
    const result = await listProfitRecords(mode, pageToken)
    setRecords(previous => pageToken ? [...previous, ...result.files ?? []] : result.files ?? [])
    setNext(result.nextPageToken)
    setListed(true)
  }

  if (!clientId) return <p className="fx-note">{config.isPending ? "正在检查 Google Drive 配置…" : "Google Drive 历史记录尚未启用。"}</p>

  return (
    <section>
      <h3>Google Drive 测算历史</h3>
      <p className="fx-note">
        记录保存在 Google Drive 的京漫跨境沙龙专用目录。用同一个 Google 账号授权，可在其他设备恢复。
        <a href="/profit-drive-privacy.html" target="_blank" rel="noopener noreferrer">Google Drive 隐私说明 ↗</a>
      </p>
      <div className="fx-search">
        <button
          className="refresh-button"
          type="button"
          disabled={busy || !oauth.data}
          onClick={() => void run(async () => {
            if (!oauth.data) return
            await authorizeDrive(oauth.data, clientId)
            setRecords([])
            setListed(false)
            setNext(undefined)
            await list()
          })}
        >
          授权 Google Drive
        </button>
        <button className="refresh-button" type="button" disabled={busy} onClick={() => void run(() => list())}>查看历史</button>
      </div>
      <div className="fx-search">
        <label className="fx-field">
          商品名称或 ASIN
          <input maxLength={100} value={name} onChange={event => setName(event.target.value)} />
        </label>
        <button
          className="refresh-button"
          type="button"
          disabled={busy || !snapshot || !name.trim()}
          onClick={() => void run(async () => {
            if (!snapshot) return
            await saveProfitRecord(mode, name.trim(), snapshot)
            setNotice("已保存到 Google Drive")
            if (listed) await list()
          })}
        >
          保存本次测算
        </button>
      </div>
      {oauth.isError && <p role="alert" className="fx-warning">无法加载 Google 授权组件。</p>}
      {error && <p role="alert" className="fx-warning">{error}</p>}
      <p role="status" className="fx-note">{busy ? "正在处理…" : notice}</p>
      {listed && records.length === 0 && <p className="fx-note">暂无测算记录。</p>}
      {records.length > 0 && (
        <ul>
          {records.map(entry => (
            <li className="fx-search" key={entry.id}>
              <span>{entry.name}</span>
              <time dateTime={entry.createdTime}>{new Date(entry.createdTime).toLocaleString("zh-CN")}</time>
              <button
                className="refresh-button"
                type="button"
                disabled={busy}
                onClick={() => void run(async () => {
                  restore(await readProfitRecord(entry.id))
                  setName(entry.name)
                  setNotice("已恢复测算参数")
                })}
              >
                恢复测算
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && <button className="refresh-button" type="button" disabled={busy} onClick={() => void run(() => list(next))}>加载更多</button>}
    </section>
  )
}
