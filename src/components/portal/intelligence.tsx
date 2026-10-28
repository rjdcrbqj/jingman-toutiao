import { useEffect, useRef, useState } from "react"
import type { IntelligenceItem, IntelligenceProfile } from "@shared/intelligence"
import { validateProfile } from "@shared/intelligence"

interface Report {
  day: string
  profileKey: string
  generatedAt: number
  items: IntelligenceItem[]
  notice: string
  sources: string[]
}
const PROFILE_KEY = "jingman-intelligence-profile-v1"
const REPORT_KEY = "jingman-intelligence-reports-v1"
const DONE_KEY = "jingman-intelligence-done-v1"
const day = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
function read<T,>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback
  } catch {
    return fallback
  }
}
const defaultProfile: IntelligenceProfile = { platforms: [], countries: [], products: "", topics: "" }

export function Intelligence() {
  const [profile, setProfile] = useState<IntelligenceProfile>(() => {
    try {
      return validateProfile(read(PROFILE_KEY, defaultProfile))
    } catch {
      return defaultProfile
    }
  })
  const [configured, setConfigured] = useState(() => !!localStorage.getItem(PROFILE_KEY))
  const [reports, setReports] = useState<Report[]>(() => read(REPORT_KEY, []))
  const [done, setDone] = useState<Record<string, string>>(() => read(DONE_KEY, {}))
  const [editing, setEditing] = useState(!configured)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [view, setView] = useState<"day" | "week">("day")
  const attempted = useRef(false)
  const today = reports.find(r => r.day === day() && r.profileKey === JSON.stringify(profile))
  const toggle = (key: "platforms" | "countries", value: string) => setProfile(p => ({ ...p, [key]: p[key].includes(value) ? p[key].filter(x => x !== value) : [...p[key], value] }))
  const generate = async (requestedProfile = profile) => {
    setBusy(true)
    setError("")
    try {
      const validated = validateProfile(requestedProfile)
      const response = await fetch("/api/intelligence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validated) })
      const result = await response.json()
      if (!response.ok) throw new Error(result?.message || result?.data?.message || "日报暂不可用")
      const report: Report = { ...result, day: day(), profileKey: JSON.stringify(validated) }
      setReports((previous) => {
        const next = [report, ...previous.filter(r => r.day !== report.day)].slice(0, 7)
        localStorage.setItem(REPORT_KEY, JSON.stringify(next))
        return next
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "日报暂不可用")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (configured && !editing && !today && !attempted.current) {
      attempted.current = true
      void generate()
    }
  }, [configured, editing, today])
  const tasks = view === "day" ? today?.items ?? [] : reports.filter(r => Date.now() - r.generatedAt < 7 * 86400000).flatMap(r => r.items).filter((item, index, all) => all.findIndex(x => x.url === item.url) === index)
  return (
    <main id="news-content" className="portal-panel intelligence-panel">
      <div className="feed-heading">
        <h2>{view === "day" ? "今日情报" : "近七日日报待办"}</h2>
        <button className="customize-platforms" type="button" onClick={() => setEditing(!editing)}>业务设置</button>
      </div>
      <p className="layout-hint">基于已接入资讯标题生成，模型可能出错；政策和行动建议请核对原文。业务设置会发送给 OpenRouter 生成日报，请勿填写敏感信息。</p>
      {editing && (
        <form onSubmit={(event) => {
          event.preventDefault()
          try {
            const next = validateProfile(profile)
            localStorage.setItem(PROFILE_KEY, JSON.stringify(next))
            setProfile(next)
            setConfigured(true)
            setEditing(false)
            attempted.current = true
            void generate(next)
          } catch {
            setError("设置保存失败，请检查输入和浏览器存储")
          }
        }}
        >
          <p>经营平台</p>
          <div className="intelligence-options">
            {["亚马逊", "Shopee", "TikTok Shop", "Temu", "独立站", "eBay", "沃尔玛"].map(x => (
              <label key={x}>
                <input type="checkbox" checked={profile.platforms.includes(x)} onChange={() => toggle("platforms", x)} />
                {" "}
                {x}
              </label>
            ))}
          </div>
          <p>销售地区</p>
          <div className="intelligence-options">
            {["美国", "英国", "欧盟", "日本", "加拿大", "东南亚", "澳大利亚", "拉美"].map(x => (
              <label key={x}>
                <input type="checkbox" checked={profile.countries.includes(x)} onChange={() => toggle("countries", x)} />
                {" "}
                {x}
              </label>
            ))}
          </div>
          <label>
            产品类别
            <input className="intelligence-input" maxLength={200} value={profile.products} onChange={e => setProfile({ ...profile, products: e.target.value })} placeholder="例如：家居、小家电" />
          </label>
          <label>
            关注主题
            <input className="intelligence-input" maxLength={200} value={profile.topics} onChange={e => setProfile({ ...profile, topics: e.target.value })} placeholder="例如：政策、物流、平台规则" />
          </label>
          <button className="primary-button" type="submit" disabled={busy}>保存并生成日报</button>
        </form>
      )}
      <div className="intelligence-actions">
        <button type="button" className="customize-platforms" onClick={() => setView("day")}>今日日报</button>
        <button type="button" className="customize-platforms" onClick={() => setView("week")}>本周待办</button>
        <button type="button" className="customize-platforms" disabled={busy || !configured} onClick={() => void generate()}>{busy ? "生成中…" : "重新生成"}</button>
      </div>
      {error && <p role="alert" className="intelligence-error">{error}</p>}
      {busy && <p role="status">正在生成，免费模型可能需要一些时间…</p>}
      {view === "day" && today && (
        <p className="layout-hint">
          生成于
          {new Date(today.generatedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
          {" "}
          ·
          {today.notice}
          {" "}
          · 数据来源：
          {today.sources.join("、")}
        </p>
      )}
      {!busy && !tasks.length && <p className="layout-hint">{view === "week" ? "近七天暂无待办。" : today ? "本次没有找到符合条件的资讯。" : configured ? "今天还没有日报。" : "请先填写业务设置。"}</p>}
      {tasks.map(item => (
        <article className="intelligence-item" key={item.url}>
          <h3>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              {item.title}
              {" "}
              ↗
            </a>
          </h3>
          <p>
            <strong>发生了什么：</strong>
            {item.summary}
          </p>
          <p>
            <strong>为什么关注：</strong>
            {item.relevance}
          </p>
          <p>
            <strong>建议：</strong>
            {item.action}
          </p>
          <small>
            {item.source}
            {item.date ? ` · ${new Date(item.date).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}` : " · 原文日期待核实"}
          </small>
          <div className="intelligence-actions">
            <button
              type="button"
              className="customize-platforms"
              onClick={() => setDone((old) => {
                const next = { ...old, [item.url]: old[item.url] === "done" ? "" : "done" }
                localStorage.setItem(DONE_KEY, JSON.stringify(next))
                return next
              })}
            >
              {done[item.url] === "done" ? "已完成 ✓" : "标记完成"}
            </button>
            <button
              type="button"
              className="customize-platforms"
              onClick={() => setDone((old) => {
                const next = { ...old, [item.url]: old[item.url] === "skip" ? "" : "skip" }
                localStorage.setItem(DONE_KEY, JSON.stringify(next))
                return next
              })}
            >
              {done[item.url] === "skip" ? "不适用 ✓" : "不适用"}
            </button>
          </div>
        </article>
      ))}
    </main>
  )
}
