import { useEffect, useRef, useState } from "react"

interface TurnstileAPI {
  render: (container: HTMLElement, options: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
declare global {
  interface Window {
    turnstile?: TurnstileAPI
  }
}
let scriptReady: Promise<void> | undefined
function loadScript() {
  if (window.turnstile) return Promise.resolve()
  if (!scriptReady) {
    scriptReady = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script")
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => {
        script.remove()
        scriptReady = undefined
        reject(new Error("验证组件加载失败"))
      }
      document.head.append(script)
    })
  }
  return scriptReady
}

export function Turnstile({ siteKey, purpose, resetKey, onToken }: { siteKey: string, purpose: "login" | "bind", resetKey: number, onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let widget: string | undefined
    onToken("")
    setError(false)
    void loadScript().then(() => {
      if (!active || !container.current) return
      if (!window.turnstile) throw new Error("验证组件尚未就绪")
      widget = window.turnstile.render(container.current, {
        "sitekey": siteKey,
        "action": `phone_${purpose}`,
        "theme": "auto",
        "size": "flexible",
        "refresh-expired": "manual",
        "callback": (token: string) => {
          if (!active) return
          setError(false)
          onToken(token)
        },
        "expired-callback": () => {
          if (!active) return
          onToken("")
          if (widget) window.turnstile?.reset(widget)
        },
        "error-callback": () => {
          if (!active) return
          onToken("")
          setError(true)
        },
      })
    }).catch(() => {
      if (active) setError(true)
    })
    return () => {
      active = false
      if (widget) window.turnstile?.remove(widget)
    }
  }, [siteKey, purpose, resetKey, attempt, onToken])
  return (
    <div className="account-verification">
      <div ref={container} />
      {error && (
        <p className="account-error" role="alert">
          安全验证暂不可用。
          <button type="button" onClick={() => setAttempt(value => value + 1)}>重新加载验证</button>
        </p>
      )}
    </div>
  )
}
