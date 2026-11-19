import { useEffect, useRef, useState } from "react"
import { Login } from "./login"
import { Profile } from "./profile"
import { History } from "./history"
import { useAccount } from "~/hooks/useAccount"
import "./account.css"

export function AccountButton() {
  const account = useAccount()
  if (!account.user && !account.canLogin) return null
  return (
    <button type="button" className="account-entry" disabled={!account.user && (account.status === "loading" || account.status === "error")} onClick={() => account.openDialog(account.user ? "account" : "login")}>
      <span className="i-ph:user-circle" aria-hidden="true" />
      <span>{account.user ? "我的账号" : "登录"}</span>
    </button>
  )
}

export function AccountStatus() {
  const account = useAccount()
  const [wechatReturn, setWechatReturn] = useState<"success" | "error" | "conflict" | null>(null)
  const [retrying, setRetrying] = useState(false)
  const confirmedWechatAccount = useRef<string | null>(null)
  useEffect(() => {
    const url = new URL(window.location.href)
    const result = url.searchParams.get("account")
    if (result === "wechat-success") setWechatReturn("success")
    if (result === "wechat-error") setWechatReturn("error")
    if (result === "wechat-conflict") setWechatReturn("conflict")
    if (["wechat-success", "wechat-error", "wechat-conflict"].includes(result ?? "")) {
      url.searchParams.delete("account")
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`)
    }
  }, [])
  const wechatConfirmed = account.status === "authenticated" && !!account.user
  useEffect(() => {
    if (wechatReturn !== "success") return
    if (confirmedWechatAccount.current && confirmedWechatAccount.current !== account.user?.account.id) setWechatReturn(null)
    else if (wechatConfirmed) confirmedWechatAccount.current = account.user!.account.id
  }, [wechatReturn, wechatConfirmed, account.user])
  const wechatResult = wechatReturn === "conflict" ? "该微信身份已属于另一账号，无法绑定；账号不会自动合并。" : wechatReturn === "error" ? "微信授权未完成或已取消，可重新发起。" : wechatReturn === "success" ? wechatConfirmed ? "微信授权已完成，当前账号已确认。" : "微信授权已返回，账号状态仍待确认。" : ""
  const pending = account.status === "error" || account.syncStatus === "pending" || account.historyStatus === "pending" || account.historyStatus === "error" || (wechatReturn === "success" && !wechatConfirmed && account.status !== "loading")
  let text = ""
  if (account.status === "loading") text = account.user ? "正在确认账号与云端数据…" : "正在确认账号状态；若刚刚退出，正在撤销登录…"
  else if (account.status === "error" && !account.user) text = "账号状态尚未确认；若刚刚退出，服务端撤销尚未确认。请重试。"
  else if (account.status === "error") text = "账号或云端数据读取失败，当前显示可能不是最新。请重试确认。"
  else if (account.syncStatus === "pending") text = "偏好尚未同步，当前修改已暂存。请重试同步。"
  else if (account.historyStatus === "error" || account.historyStatus === "pending") text = "阅读记录尚未同步或最新列表未确认，请重试。"
  else if (account.syncStatus === "syncing" || account.syncStatus === "loading") text = "正在同步个人偏好…"
  else if (account.user && account.syncStatus === "synced") text = "账号偏好已同步"
  if (!text && !wechatResult && !account.layoutWarning) return null
  return (
    <div className={`account-status ${pending || wechatResult || account.layoutWarning ? "account-status-warning" : ""}`} role="status" aria-live="polite">
      {text && <span>{text}</span>}
      {account.layoutWarning && <span>{account.layoutWarning}</span>}
      {wechatResult && <span>{wechatResult}</span>}
      {pending && (
        <button
          type="button"
          disabled={retrying}
          onClick={() => {
            setRetrying(true)
            void account.retry().finally(() => setRetrying(false))
          }}
        >
          {retrying ? "正在重试…" : "重试确认"}
        </button>
      )}
      {wechatResult && <button type="button" onClick={() => setWechatReturn(null)}>关闭提示</button>}
    </div>
  )
}

export function AccountPrivacy() {
  return <p className="account-privacy">游客关注、主题和自定义设置仅保存在此浏览器；登录后保存至账号。本站使用安全 Cookie 维持会话；手机号通过服务端带密钥的 HMAC 摘要匹配，仅持久保存脱敏号码，不保存完整手机号明文。短信由腾讯云发送，安全验证由 Cloudflare Turnstile 提供；微信授权由微信官方提供，本站保存授权身份标识。登录后最多保存200条原文点击（来源、标题、网址和服务器点击时间），可单条删除或清空。验证码仅用于本次验证。</p>
}

export function AccountDialog() {
  const account = useAccount()
  const ref = useRef<HTMLDialogElement>(null)
  const visible = !!account.dialog && (!!account.user || account.dialog === "login")
  const confirming = !!account.user && account.status !== "authenticated"
  useEffect(() => {
    if (visible) ref.current?.showModal()
  }, [visible])
  if (!visible) return null
  const title = account.user ? account.dialog === "history" ? "阅读记录" : "我的账号" : "登录京漫跨境沙龙"
  return (
    <dialog
      ref={ref}
      className="portal-dialog account-dialog"
      aria-labelledby="account-dialog-title"
      onCancel={() => account.openDialog(null)}
      onClick={(event) => {
        if (event.target === event.currentTarget) account.openDialog(null)
      }}
    >
      <div className="dialog-body" key={account.user?.account.id ?? "guest"}>
        <div className="panel-heading">
          <h2 id="account-dialog-title">{title}</h2>
          <button type="button" className="icon-button" aria-label="关闭账号窗口" autoFocus onClick={() => account.openDialog(null)}><span className="i-ph:x" aria-hidden="true" /></button>
        </div>
        <AccountStatus />
        <div hidden={confirming} inert={confirming}>
          {account.user ? account.dialog === "history" ? <History /> : <Profile /> : <Login />}
        </div>
        <AccountPrivacy />
      </div>
    </dialog>
  )
}
