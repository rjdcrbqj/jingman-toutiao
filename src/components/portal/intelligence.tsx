import { useEffect, useRef, useState } from "react"
import type { IntelligenceItem, IntelligenceProfile, IntelligenceTopic } from "@shared/intelligence"
import { intelligenceTopics, isSelectedTask, sortIntelligence, validateCount, validateIntelligenceTopic, validateProfile } from "@shared/intelligence"

interface Report {
  topic?: IntelligenceTopic
  requestedCount?: number
  contentVersion?: number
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
const COUNT_KEY = "jingman-intelligence-count-v1"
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
  const [count, setCount] = useState(() => {
    try {
      return String(validateCount(read(COUNT_KEY, 6)))
    } catch {
      return "6"
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(COUNT_KEY, JSON.stringify(validateCount(Number(count))))
    } catch { /* retain last valid selection */ }
  }, [count])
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
  const [topic, setTopic] = useState<IntelligenceTopic>("all")
  const attempted = useRef(false)
  const today = reports.find(r => r.day === day() && r.profileKey === JSON.stringify(profile) && (r.topic ?? "all") === topic)
  const toggle = (key: "platforms" | "countries", value: string) => setProfile(p => ({ ...p, [key]: p[key].includes(value) ? p[key].filter(x => x !== value) : [...p[key], value] }))
  const generate = async (requestedProfile = profile) => {
    const reportDay = day()
    setBusy(true)
    setError("")
    try {
      const validated = validateProfile(requestedProfile)
      const requestedCount = validateCount(Number(count))
      const response = await fetch("/api/intelligence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...validated, count: requestedCount, topic }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result?.message || result?.data?.message || "日报暂不可用")
      const report: Report = { ...result, topic, day: reportDay, profileKey: JSON.stringify(validated) }
      setReports((previous) => {
        const next = [report, ...previous.filter(r =>
          report.generatedAt - r.generatedAt < 7 * 86400000
          && (r.day !== report.day || (r.topic ?? "all") !== topic),
        )]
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
  const tasks = sortIntelligence(view === "day" ? today?.items ?? [] : reports.filter(r => Date.now() - r.generatedAt < 7 * 86400000).flatMap(r => r.items).filter((item, index, all) => isSelectedTask(done[item.url]) && all.findIndex(x => x.url === item.url) === index))
  const setTask = (url: string, state: string) => {
    try {
      const next = { ...done, [url]: state }
      localStorage.setItem(DONE_KEY, JSON.stringify(next))
      setDone(next)
    } catch {
      setError("待办保存失败，请检查浏览器存储")
    }
  }
  return (
    <main id="news-content" className="portal-panel intelligence-panel">
      <div className="feed-heading">
        <h2>{view === "day" ? "今日情报" : "近七日日报待办"}</h2>
        <button className="customize-platforms" type="button" onClick={() => setEditing(!editing)}>业务设置</button>
      </div>
      <p className="layout-hint">基于已接入资讯标题及可获取的正文节选生成，模型可能出错；政策和行动建议请核对原文。业务设置会发送给 OpenRouter 生成日报，请勿填写敏感信息。</p>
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
        {view === "day" && (
          <label>
            情报专题
            {" "}
            <select
              className="intelligence-input"
              style={{ width: "auto", display: "inline-block" }}
              value={topic}
              disabled={busy}
              onChange={(event) => {
                setTopic(validateIntelligenceTopic(event.target.value))
                setError("")
              }}
            >
              {Object.entries(intelligenceTopics).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        )}
        <label>
          生成条数
          {" "}
          <input aria-label="生成条数" className="intelligence-input" style={{ width: "6rem", display: "inline-block" }} type="number" min="1" step="1" list="intelligence-count-options" value={count} disabled={busy} onChange={e => setCount(e.target.value)} />
          <datalist id="intelligence-count-options">
            {[3, 6, 10, 20].map(value => <option key={value} value={value} />)}
          </datalist>
        </label>
        <button type="button" className="customize-platforms" onClick={() => setView("day")}>今日日报</button>
        <button type="button" className="customize-platforms" onClick={() => setView("week")}>本周待办</button>
        <button
          type="button"
          className="customize-platforms"
          disabled={busy || !configured}
          onClick={() => {
            setView("day")
            void generate()
          }}
        >
          {busy ? "生成中…" : today ? "重新生成" : "生成日报"}
        </button>
      </div>
      {view === "day" && <p className="layout-hint">选择专题和条数后生成日报。按北京时间日期从新到旧排列，同一天优先显示重要程度较高的情报，日期不明的置后。</p>}
      {view === "day" && today && (
        <p className="layout-hint">
          本次生成
          {today.items.length}
          {" "}
          条
          {today.requestedCount ? ` / 期望 ${today.requestedCount} 条` : ""}
          。
          {today.requestedCount && today.items.length < today.requestedCount ? "本次有效相关资讯不足，已展示可用结果。" : ""}
        </p>
      )}
      {error && <p role="alert" className="intelligence-error">{error}</p>}
      {busy && <p role="status">正在生成，免费模型可能需要一些时间…</p>}
      {view === "day" && today && today.contentVersion !== 3 && <p className="layout-hint">这是旧版日报，点击“重新生成”可按新版要求更新内容。</p>}
      {view === "week" && <p className="layout-hint">仅显示近七天你主动加入的事项和已完成事项；浏览资讯不会自动创建任务。</p>}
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
      {!busy && !tasks.length && <p className="layout-hint">{view === "week" ? "暂无已加入的待办。可在今日日报中选择“加入待办”。" : today ? "本次没有找到符合条件的资讯。" : configured ? "所选专题今天还没有日报。" : "请先填写业务设置。"}</p>}
      {tasks.map(item => (
        <article className="intelligence-item" key={item.url}>
          <h3>
            <a href={item.url} target="_blank" rel="noopener noreferrer">
              {item.title}
              {" "}
              ↗
            </a>
          </h3>
          <small>
            重要程度：
            {item.importance ? ({ high: "高", medium: "中", low: "低" }[item.importance] ?? "待评估") : "待评估"}
          </small>
          <p>
            <strong>资讯要点：</strong>
            {item.summary.trim() === item.title.trim() ? "当前只有标题信息，适用范围与具体细节需查看原文核实。" : item.summary}
          </p>
          <p>
            <strong>与你的关系：</strong>
            {/^[高中低]$/.test(item.relevance.trim()) ? "旧版仅给出优先级，尚未说明与你业务的具体关联。" : item.relevance}
          </p>
          <p>
            <strong>下一步：</strong>
            {item.action}
          </p>
          <small>
            {item.source}
            {item.date ? ` · ${new Date(item.date).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}` : " · 原文日期待核实"}
          </small>
          <p className="layout-hint">{item.evidence === "excerpt" ? "分析依据：正文节选（非全文核验）" : "分析依据：仅标题"}</p>
          {item.category && (
            <p>
              <strong>业务分类：</strong>
              {item.category}
            </p>
          )}
          {item.score !== undefined && (
            <p>
              <strong>业务评分：</strong>
              {item.score}
              /10（模型评估） ·
              {item.scoreReason}
            </p>
          )}
          {item.scope && (
            <p>
              <strong>适用范围：</strong>
              {item.scope}
            </p>
          )}
          {item.effectiveDate && (
            <p>
              <strong>生效时间：</strong>
              {item.effectiveDate}
            </p>
          )}
          {!!item.relatedSources?.length && (
            <p>
              <strong>同一事件参考：</strong>
              {item.relatedSources.map(source => (
                <a key={source.id} href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.source}
                  ：
                  {source.title}
                  {" "}
                  ↗
                  {" "}
                </a>
              ))}
            </p>
          )}
          <div className="intelligence-actions">
            <button type="button" className="customize-platforms" onClick={() => setTask(item.url, isSelectedTask(done[item.url]) ? "" : "todo")}>
              {isSelectedTask(done[item.url]) ? "移出待办" : "加入待办"}
            </button>
            {isSelectedTask(done[item.url]) && (
              <button
                type="button"
                className="customize-platforms"
                onClick={() => setTask(item.url, done[item.url] === "done" ? "todo" : "done")}
              >
                {done[item.url] === "done" ? "已完成 ✓" : "标记完成"}
              </button>
            )}
            <button
              type="button"
              className="customize-platforms"
              onClick={() => setTask(item.url, done[item.url] === "skip" ? "" : "skip")}
            >
              {done[item.url] === "skip" ? "不适用 ✓" : "不适用"}
            </button>
          </div>
        </article>
      ))}
    </main>
  )
}
