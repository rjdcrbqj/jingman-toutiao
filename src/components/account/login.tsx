import { useEffect, useState } from "react"
import { AccountRequestError } from "@shared/account-client-state"
import { Turnstile } from "./turnstile"
import { useAccount } from "~/hooks/useAccount"

export function PhoneLogin({ purpose }: { purpose: "login" | "bind" }) {
  const account = useAccount()
  const intentGeneration = account.generation
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [token, setToken] = useState("")
  const [resetKey, setResetKey] = useState(0)
  const [challenge, setChallenge] = useState("")
  const [remaining, setRemaining] = useState(0)
  const [deadline, setDeadline] = useState(0)
  const [busy, setBusy] = useState<"send" | "verify" | null>(null)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  useEffect(() => {
    if (!deadline) return
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) window.clearInterval(timer)
    }, 500)
    return () => window.clearInterval(timer)
  }, [deadline])
  const validPhone = /^1[3-9]\d{9}$/.test(phone)
  const fail = (cause: unknown) => {
    setError(cause instanceof AccountRequestError && cause.status === 409 && purpose === "bind"
      ? "该手机号已属于另一账号，无法绑定；账号不会自动合并。"
      : cause instanceof AccountRequestError && cause.status === 429
        ? "操作频繁，请稍后再试；不会自动重发验证码。"
        : cause instanceof AccountRequestError && cause.status === 401
          ? "登录状态已失效，请重新登录。"
          : "验证或请求未完成。请检查验证码是否正确、是否过期，再手动重试。")
  }
  const send = async () => {
    if (!validPhone || !token || busy || remaining) return
    setBusy("send")
    setError("")
    setMessage("")
    try {
      const result = await account.sendOTP({ phone: `+86${phone}`, turnstileToken: token, purpose }, intentGeneration)
      setChallenge(result.challengeId)
      setCode("")
      const seconds = Math.max(60, result.retryAfter)
      setRemaining(seconds)
      setDeadline(Date.now() + seconds * 1000)
      setMessage("验证码已发送，5分钟内有效。请查收短信。")
    } catch (cause) {
      fail(cause)
    } finally {
      setToken("")
      setResetKey(value => value + 1)
      setBusy(null)
    }
  }
  return (
    <form
      className="account-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!challenge || !/^\d{6}$/.test(code) || busy) return
        setBusy("verify")
        setError("")
        setMessage("")
        void (purpose === "bind" ? account.bindPhone({ challengeId: challenge, code }, intentGeneration) : account.loginPhone({ challengeId: challenge, code }, intentGeneration)).then(() => {
          setCode("")
          setChallenge("")
          // The hook owns session confirmation and any ensuing error state.
        }).catch(fail).finally(() => setBusy(null))
      }}
    >
      <label htmlFor={`account-phone-${purpose}`}>中国大陆手机号</label>
      <div className="account-phone-field">
        <span>+86</span>
        <input
          id={`account-phone-${purpose}`}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="11位手机号"
          maxLength={11}
          value={phone}
          disabled={!!busy}
          onChange={(event) => {
            setPhone(event.target.value.replace(/\D/g, "").slice(0, 11))
            setChallenge("")
            setCode("")
            setMessage("")
            setError("")
          }}
        />
      </div>
      {account.config?.turnstileSiteKey
        ? <Turnstile siteKey={account.config.turnstileSiteKey} purpose={purpose} resetKey={resetKey} onToken={setToken} />
        : <p className="account-muted">短信安全验证尚未配置。</p>}
      <button type="button" className="account-secondary" disabled={!validPhone || !token || !!busy || remaining > 0} onClick={() => void send()}>{busy === "send" ? "正在发送…" : remaining > 0 ? `${remaining}秒后可重新获取` : challenge ? "重新获取验证码" : "获取验证码"}</button>
      <label htmlFor={`account-code-${purpose}`}>6位短信验证码</label>
      <input id={`account-code-${purpose}`} className="account-input" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="输入6位验证码" maxLength={6} value={code} disabled={!!busy || !challenge} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      {message && <p role="status" className="account-muted">{message}</p>}
      {error && <p role="alert" className="account-error">{error}</p>}
      <button className="primary-button" type="submit" disabled={!challenge || !/^\d{6}$/.test(code) || !!busy}>{busy === "verify" ? "正在验证…" : purpose === "bind" ? "验证并绑定手机号" : "验证并登录"}</button>
    </form>
  )
}

export function WechatLogin({ purpose }: { purpose: "login" | "bind" }) {
  const { startWechat, generation } = useAccount()
  const intentGeneration = generation
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <div className="account-wechat">
      <button
        type="button"
        className="account-secondary"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          setError("")
          void startWechat(purpose, intentGeneration).catch(() => {
            setError("微信授权尚未开始，请稍后重试。")
          }).finally(() => setBusy(false))
        }}
      >
        <span className="i-ph:wechat-logo" aria-hidden="true" />
        {busy ? "正在前往微信…" : purpose === "bind" ? "前往微信官方授权并绑定" : "使用微信官方授权登录"}
      </button>
      <p className="account-muted">将跳转至微信官方页面完成授权，可取消后返回本站。</p>
      {error && <p className="account-error" role="alert">{error}</p>}
    </div>
  )
}

export function Login() {
  const { config } = useAccount()
  return (
    <>
      <p className="dialog-description">登录后，在不同设备恢复关注、主题、自定义栏目和阅读记录。</p>
      {config?.methods.phone ? <PhoneLogin purpose="login" /> : <p className="account-muted">手机号登录尚未开通。</p>}
      {config?.methods.wechat ? <WechatLogin purpose="login" /> : <p className="account-muted">微信登录尚未开通。</p>}
    </>
  )
}
