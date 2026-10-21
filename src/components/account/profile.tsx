import { useState } from "react"
import { sources } from "@shared/sources"
import { PhoneLogin, WechatLogin } from "./login"
import { useAccount } from "~/hooks/useAccount"
import { useDark } from "~/hooks/useDark"

export function Profile() {
  const account = useAccount()
  const { setDark } = useDark()
  const [binding, setBinding] = useState(false)
  const [importing, setImporting] = useState(false)
  if (!account.user) return null
  const hasPhone = account.user.identities.some(identity => identity.provider === "phone")
  const hasWechat = account.user.identities.some(identity => identity.provider === "wechat")
  return (
    <div className="account-profile">
      <p className="dialog-description">个人偏好和阅读记录仅关联当前账号。</p>
      <dl className="account-identities">
        {account.user.identities.map(identity => (
          <div key={identity.provider}>
            <dt>{identity.provider === "phone" ? "手机号" : "微信"}</dt>
            <dd>{identity.label}</dd>
          </div>
        ))}
      </dl>
      <section className="account-section">
        <h3>阅读偏好</h3>
        <label className="account-theme">
          主题
          <select value={account.preferences.theme} onChange={event => setDark(event.target.value as "auto" | "light" | "dark")}>
            <option value="auto">跟随系统</option>
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select>
        </label>
        <p className="account-muted">
          已关注
          {account.preferences.focus.length}
          {" "}
          个来源，可在资讯旁或「信息来源」中调整。
        </p>
        {account.preferences.focus.length > 0 && (
          <div className="account-focus-summary">
            {account.preferences.focus.map(id => (
              <span key={id}>
                {sources[id]?.name}
                {sources[id]?.title ? ` · ${sources[id].title}` : ""}
              </span>
            ))}
          </div>
        )}
        {account.guestImportAvailable && (
          <div className="account-import">
            <p>此账号尚未保存偏好。可将当前浏览器的游客关注、主题和自定义设置导入一次。</p>
            <button
              type="button"
              className="account-secondary"
              disabled={importing}
              onClick={() => {
                setImporting(true)
                void account.importGuest().finally(() => setImporting(false))
              }}
            >
              {importing ? "正在导入…" : "导入此浏览器的游客偏好"}
            </button>
          </div>
        )}
      </section>
      <section className="account-section">
        <h3>登录方式</h3>
        {!hasPhone && (account.config?.methods.phone
          ? (
              <>
                <button type="button" className="account-secondary" aria-expanded={binding} onClick={() => setBinding(value => !value)}>{binding ? "收起手机号绑定" : "绑定手机号"}</button>
                {binding && <PhoneLogin purpose="bind" />}
              </>
            )
          : <p className="account-muted">手机号绑定尚未开通。</p>)}
        {!hasWechat && (account.config?.methods.wechat ? <WechatLogin purpose="bind" /> : <p className="account-muted">微信绑定尚未开通。</p>)}
        <p className="account-muted">已属于其他账号的身份无法绑定，账号不会自动合并。</p>
      </section>
      <div className="account-actions">
        <button
          type="button"
          className="account-secondary"
          onClick={() => {
            account.openDialog("history")
            void account.loadHistory()
          }}
        >
          查看阅读记录
        </button>
        <button
          type="button"
          className="account-danger"
          onClick={() => {
            account.openDialog(null)
            void account.logout()
          }}
        >
          退出登录
        </button>
      </div>
      <p className="account-muted">退出后立即停止显示账号资料；服务端撤销状态会显示在页面顶部。</p>
    </div>
  )
}
