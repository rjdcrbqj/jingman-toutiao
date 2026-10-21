import type { SourceID, SourceResponse } from "@shared/types"
import type { FeedEntry } from "@shared/portal"
import type { Topic } from "@shared/topic"
import type { TopicJob, TopicJobResult } from "@shared/topic-jobs"
import { useEffect, useRef, useState } from "react"
import { sources } from "@shared/sources"
import { filterTopicEntries, mergeTopicEntries, platformSearchLink, searchProgressLabel, topicEntryTime, topicPlatformIds, topicSources } from "@shared/topic"
import { runTopicJobs } from "@shared/topic-jobs"
import { moveItem } from "@shared/portal-layout"
import { searchProviders } from "@shared/topic-search"
import type { SearchPlatform } from "@shared/topic-search"
import { NewsRow } from "./feed"
import { SortableButton } from "./layout"
import { useFocus } from "~/hooks/useFocus"

async function getJSON(path: string, signal: AbortSignal): Promise<SourceResponse> {
  const response = await fetch(path, { signal })
  const data = await response.json()
  if (!response.ok) throw new Error(response.status === 429 ? "搜索较频繁，稍后可重试" : "暂时无法获取，仍可前往平台搜索")
  if (!Array.isArray(data.items) || !sources[data.id as SourceID] || !["success", "cache"].includes(data.status)) throw new Error("来源返回格式异常")
  return data
}
export function TopicFeed({ topic, query, refresh, edit, change }: { topic: Topic, query: string, refresh: number, edit: () => void, change: (topic: Topic) => void }) {
  const [platform, setPlatform] = useState<SourceID | "all">("all")
  const [results, setResults] = useState<Record<string, TopicJobResult<SourceResponse>>>({})
  const [total, setTotal] = useState(0)
  const [running, setRunning] = useState(false)
  const [termCount, setTermCount] = useState(2)
  const [visible, setVisible] = useState(20)
  const [includeExisting, setIncludeExisting] = useState(false)
  const activeJobs = useRef<{ jobs: TopicJob<SourceResponse>[], controller: AbortController, fingerprint: string } | null>(null)
  const { isFocused, toggleFocus } = useFocus()
  const ids = topicSources(topic)
  const platformIds = topicPlatformIds(topic)
  const fingerprint = JSON.stringify([topic.id, topic.include, topic.exclude, topic.period, topic.sort, [...ids].sort()])
  useEffect(() => {
    setTermCount(2)
    setPlatform("all")
    setVisible(20)
  }, [fingerprint])
  useEffect(() => {
    const controller = new AbortController()
    setResults({})
    setRunning(true)
    const keywords = topic.include.slice(0, termCount)
    const jobs: { key: string, run: (signal: AbortSignal) => Promise<SourceResponse> }[] = []
    const has = (name: string) => ids.some(id => sources[id].name === name)
    for (const provider of Object.keys(searchProviders) as SearchPlatform[]) {
      if (!has(searchProviders[provider].name)) continue
      for (const keyword of keywords) {
        const params = new URLSearchParams({ platform: provider, q: keyword, period: topic.period, sort: topic.sort })
        jobs.push({ key: `search:${provider}:${keyword}`, run: signal => getJSON(`/api/topic-search?${params}`, signal) })
      }
    }
    const preferred = ["amz123", "weibo", "baidu", "bilibili-hot-search", "aihot", "xiaoyuzhou-ai", "xiaoyuzhou-crossborder"]
    const ordered = [...ids].sort((a, b) => (!preferred.includes(a) ? 100 : preferred.indexOf(a)) - (!preferred.includes(b) ? 100 : preferred.indexOf(b)))
    if (includeExisting) {
      for (const id of ordered) jobs.push({ key: `source:${id}`, run: signal => getJSON(`/api/s?id=${encodeURIComponent(id)}`, signal) })
    }
    activeJobs.current = { jobs, controller, fingerprint }
    setTotal(jobs.length)
    void runTopicJobs(jobs, controller.signal, result => setResults(previous => ({ ...previous, [result.key]: result }))).finally(() => {
      if (!controller.signal.aborted) setRunning(false)
    })
    return () => controller.abort()
  }, [fingerprint, refresh, termCount, includeExisting])
  const responses = Object.values(results).flatMap(r => r.status === "success" ? [r.value] : [])
  const matched = filterTopicEntries(mergeTopicEntries(responses, platform), topic)
  const textMatches = (e: FeedEntry) => !query.trim() || `${e.item.title} ${e.item.extra?.hover ?? ""} ${sources[e.sourceId].name}`.toLowerCase().includes(query.trim().toLowerCase())
  const known = matched.known.filter(textMatches)
  const unknown = matched.unknown.filter(textMatches)
  const searchURLs = new Set(Object.entries(results).flatMap(([key, value]) => key.startsWith("search:") && value.status === "success" ? value.value.items.map(i => `${value.value.id}:${i.url}`) : []))
  const row = (entry: FeedEntry, index: number) => {
    const search = searchURLs.has(`${entry.sourceId}:${entry.item.url}`)
    const subtitle = search ? Object.values(searchProviders).find(p => p.name === sources[entry.sourceId].name)?.label : undefined
    return <NewsRow key={entry.key} entry={entry} index={index} followed={isFocused(entry.sourceId)} onFollow={() => toggleFocus(entry.sourceId)} contextLabel={search ? "主题搜索" : "现有资讯匹配"} timeOverride={topicEntryTime(entry, search)} subtitleOverride={subtitle} />
  }
  const failedCount = Object.values(results).filter(r => r.status === "error").length
  const retryFailed = () => {
    const current = activeJobs.current
    if (!current || current.controller.signal.aborted || current.fingerprint !== fingerprint) return
    const jobs = current.jobs.filter(j => results[j.key]?.status === "error")
    setResults(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => !jobs.some(j => j.key === key))))
    setRunning(true)
    void runTopicJobs(jobs, current.controller.signal, result => setResults(previous => ({ ...previous, [result.key]: result }))).finally(() => {
      if (!current.controller.signal.aborted) setRunning(false)
    })
  }
  return (
    <section className="topic-feed" aria-label="个性化主题内容">
      <div className="platform-toolbar">
        <div className="platform-filters" aria-label="主题平台筛选">
          <button type="button" className={`all-platforms${platform === "all" ? " active" : ""}`} onClick={() => setPlatform("all")}>全部平台</button>
          <div className="platform-bar" aria-label="可滚动主题平台列表">
            {platformIds.map(id => (
              <SortableButton
                key={id}
                id={id}
                group={`topic-${topic.id}`}
                items={platformIds}
                active={platform === id}
                onClick={() => {
                  setPlatform(id)
                  setVisible(20)
                }}
                onMove={(a, b, edge) => change({ ...topic, platforms: moveItem(platformIds, a as SourceID, b as SourceID, edge) })}
              >
                {sources[id].name}
              </SortableButton>
            ))}
          </div>
        </div>
        <button type="button" className="customize-platforms" onClick={edit}>
          <span className="i-ph:sliders-horizontal" />
          主题设置
        </button>
      </div>
      <p className="layout-hint">
        {topic.include.join(" · ")}
        {" "}
        ·
        {" "}
        {({ "24h": "近24小时", "7d": "近7天", "30d": "近30天", "all": "不限时间" })[topic.period]}
        {" "}
        ·
        {" "}
        {topic.sort === "latest" ? "最新优先" : "相关优先"}
        {" "}
        · 本机保存
      </p>
      <div className="topic-capabilities">
        <div className="topic-search-heading">
          <strong>主动关键词搜索</strong>
          <label>
            <input type="checkbox" checked={includeExisting} onChange={e => setIncludeExisting(e.target.checked)} />
            {" "}
            同时显示现有资讯匹配
          </label>
        </div>
        <p>按你的包含词分别搜索网站，获取热榜之外的内容。已接入AMZ123、华尔街见闻的文章搜索及GitHub项目搜索；百度资讯搜索受限时会提示。微博、知乎待官方接口配置。</p>
        <p>每个网站每个词先搜索前20条，再按排除词、时间和排序整理；不代表全站全部结果。</p>
        <p role="status">
          {running ? "正在分批获取" : "本轮获取结束"}
          ：
          {Object.keys(results).length}
          {" "}
          /
          {" "}
          {total}
          {" "}
          项（成功
          {Object.keys(results).length - failedCount}
          ，失败
          {failedCount}
          ） · 已安排的包含词
          {" "}
          {Math.min(termCount, topic.include.length)}
          {" "}
          /
          {" "}
          {topic.include.length}
        </p>
        {termCount < topic.include.length && <button type="button" className="primary-button" disabled={running} onClick={() => setTermCount(n => n + 2)}>继续搜索其他关键词</button>}
        {failedCount > 0 && (
          <button type="button" className="topic-retry" disabled={running} onClick={retryFailed}>
            重试失败项目（
            {failedCount}
            ）
          </button>
        )}
        <details>
          <summary>查看各平台状态与搜索入口</summary>
          <div className="topic-platform-status">
            {platformIds.map((id) => {
              const name = sources[id].name
              const rows = Object.entries(results).filter(([key, r]) => key.startsWith("source:") && key.substring(7) in sources && sources[key.substring(7) as SourceID].name === name && r)
              const provider = (Object.keys(searchProviders) as SearchPlatform[]).find(key => searchProviders[key].name === name)
              const searches = provider ? Object.entries(results).filter(([key]) => key.startsWith(`search:${provider}:`)) : []
              const cached = searches.some(([, r]) => r.status === "success" && r.value.status === "cache")
              const link = platformSearchLink(id, topic.include[0])
              return (
                <div key={id}>
                  <strong>{name}</strong>
                  <span>
                    {provider ? `${searchProviders[provider].label} · ${searchProgressLabel(searches.map(([, r]) => r), Math.min(termCount, topic.include.length))}` : name === "微博" || name === "知乎" ? "主动搜索待官方授权" : "尚未接入主动搜索"}
                    {cached && " · 搜索缓存"}
                    {" "}
                    ·
                    {" "}
                    {rows.length ? rows.every(([, r]) => r.status === "error") ? "现有资讯暂不可用" : "已获取现有资讯" : includeExisting && running ? "现有资讯排队中" : "未获取现有资讯"}
                  </span>
                  {searches.map(([key, r]) => r.status === "error"
                    ? (
                        <small className="topic-search-error" key={key}>
                          关键词“
                          {key.split(":").slice(2).join(":")}
                          ”：
                          {r.message}
                        </small>
                      )
                    : null)}
                  {link && (
                    <a href={link} target="_blank" rel="noopener noreferrer">
                      前往
                      {name}
                      搜索 ↗
                    </a>
                  )}
                </div>
              )
            })}
          </div>
        </details>
      </div>
      <main className="portal-panel feed-panel topic-results" id="news-content" tabIndex={-1}>
        <div className="feed-heading">
          <h2>{includeExisting ? "主题搜索与资讯匹配" : "主动搜索结果"}</h2>
          <span className="feed-count">
            {known.length + unknown.length}
            {" "}
            条匹配
          </span>
        </div>
        {known.length > 0 && <div className="news-stream">{known.slice(0, visible).map(row)}</div>}
        {unknown.length > 0 && (
          <section className="topic-unknown">
            <h3>
              发布时间未确认 ·
              {unknown.length}
              {" "}
              条
            </h3>
            <p>这些内容符合关键词，但无法确认是否在所选时间范围内，单独列出供参考。</p>
            <div className="news-stream">{unknown.slice(0, visible).map((entry, index) => row(entry, known.length + index))}</div>
          </section>
        )}
        {!known.length && !unknown.length && (
          <div className="feed-empty">
            <h3>{running ? "正在查找相关内容" : "暂未找到匹配内容"}</h3>
            <p>{platform !== "all" && !Object.values(searchProviders).some(p => p.name === sources[platform].name) ? "该平台尚未接入主动搜索，可在平台状态中打开站外搜索，或勾选上方现有资讯匹配。" : "可调整包含词、排除词、平台或时间范围；搜到的文章也可能因日期或排除词被过滤。搜索失败和没有匹配会分别显示在平台状态中。"}</p>
            <button type="button" className="primary-button" onClick={edit}>调整主题</button>
          </div>
        )}
        {(known.length > visible || unknown.length > visible) && <div className="load-more"><button type="button" onClick={() => setVisible(n => n + 20)}>展开更多匹配内容</button></div>}
      </main>
    </section>
  )
}
