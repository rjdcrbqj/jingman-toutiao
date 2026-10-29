import type { SourceID } from "@shared/types"
import type { FeedEntry } from "@shared/portal"
import type { Topic } from "@shared/topic"
import type { TopicJob, TopicJobResult } from "@shared/topic-jobs"
import { useEffect, useRef, useState } from "react"
import { sources } from "@shared/sources"
import { filterTopicEntries, mergeTopicEntries, platformSearchLink, searchProgressLabel, topicEntryTime, topicFeedSources, topicPlatformIds, topicPlatformsWithContent, topicSources, topicSubscriptionSources, topicTextMatches } from "@shared/topic"
import { runTopicJobs } from "@shared/topic-jobs"
import { moveItem } from "@shared/portal-layout"
import { searchProviders } from "@shared/topic-search"
import type { SearchPlatform } from "@shared/topic-search"
import type { TopicSearchBatch, WebSearchRequest } from "@shared/topic-web-search"
import { webReplyLabel, webSearchPayload } from "@shared/topic-web-search"
import { NewsRow } from "./feed"
import { SortableButton } from "./layout"
import { useFocus } from "~/hooks/useFocus"

async function getJSON(path: string, signal: AbortSignal): Promise<TopicSearchBatch> {
  const response = await fetch(path, { signal })
  const data = await response.json()
  if (!response.ok) throw new Error(response.status === 429 ? "搜索较频繁，稍后可重试" : "暂时无法获取，仍可前往平台搜索")
  if (!Array.isArray(data.items) || !sources[data.id as SourceID] || !["success", "cache"].includes(data.status)) throw new Error("来源返回格式异常")
  return { responses: [data] }
}
async function getWebJSON(request: WebSearchRequest, signal: AbortSignal): Promise<TopicSearchBatch> {
  const response = await fetch("/api/topic-web-search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal })
  const data = await response.json()
  if (!response.ok) throw new Error(data.data?.reason === "provider_quota" ? "跨站搜索服务额度不足，站内搜索仍可使用" : data.data?.reason === "provider_auth" ? "跨站搜索服务配置暂不可用" : response.status === 429 ? "跨站搜索次数已达上限，请稍后再试" : response.status === 503 ? "跨站搜索尚未开通" : "跨站搜索暂不可用，请稍后重试")
  return webSearchPayload(data)
}
export function TopicFeed({ topic, query, refresh, edit, change }: { topic: Topic, query: string, refresh: number, edit: () => void, change: (topic: Topic) => void }) {
  const [platform, setPlatform] = useState<SourceID | "all">("all")
  const [results, setResults] = useState<Record<string, TopicJobResult<TopicSearchBatch>>>({})
  const [total, setTotal] = useState(0)
  const [running, setRunning] = useState(false)
  const [termCount, setTermCount] = useState(2)
  const [visible, setVisible] = useState(20)
  const [includeExisting, setIncludeExisting] = useState(false)
  const [webConfig, setWebConfig] = useState<{ configured: boolean, dailyLimit: number } | null>()
  const [webTarget, setWebTarget] = useState<SourceID | "all">("all")
  const webEnabled = webConfig?.configured === true
  const activeJobs = useRef<{ jobs: TopicJob<TopicSearchBatch>[], controller: AbortController, fingerprint: string } | null>(null)
  const { isFocused, toggleFocus } = useFocus()
  const ids = topicSources(topic)
  const platformIds = topicPlatformIds(topic)
  const fingerprint = JSON.stringify([topic.id, topic.include, topic.exclude, topic.period, topic.sort, [...ids].sort()])
  useEffect(() => {
    const controller = new AbortController()
    void fetch("/api/topic-web-search?status=1", { signal: controller.signal }).then(async (r) => {
      if (!r.ok) throw new Error("配置暂不可用")
      const config = await r.json()
      if (typeof config.configured !== "boolean" || typeof config.dailyLimit !== "number") throw new Error("配置暂不可用")
      if (!controller.signal.aborted) setWebConfig(config)
    }).catch(() => {
      if (!controller.signal.aborted) setWebConfig(null)
    })
    return () => controller.abort()
  }, [refresh])
  useEffect(() => {
    setTermCount(2)
    setPlatform("all")
    setVisible(20)
    setWebTarget("all")
  }, [fingerprint])
  useEffect(() => {
    const controller = new AbortController()
    setResults({})
    setRunning(true)
    const keywords = topic.include.slice(0, termCount)
    const jobs: TopicJob<TopicSearchBatch>[] = []
    const preferred = ["amz123", "aihot", "xiaoyuzhou-ai", "xiaoyuzhou-crossborder"]
    const ordered = [...ids].sort((a, b) => (!preferred.includes(a) ? 100 : preferred.indexOf(a)) - (!preferred.includes(b) ? 100 : preferred.indexOf(b)))
    const subscriptions = topicFeedSources(ordered, false)
    // Load subscriptions first so a slow search cannot hold back their content.
    for (const id of subscriptions) jobs.push({ key: `source:${id}`, run: signal => getJSON(`/api/s?id=${encodeURIComponent(id)}`, signal) })
    if (webEnabled && platformIds.length) {
      for (const keyword of keywords) {
        jobs.push({ key: `web:${keyword}`, run: signal => getWebJSON({ q: keyword, period: topic.period, sort: topic.sort, platforms: webTarget === "all" || !platformIds.includes(webTarget) ? platformIds : [webTarget] }, signal) })
      }
    }
    const has = (name: string) => ids.some(id => sources[id].name === name)
    for (const provider of Object.keys(searchProviders) as SearchPlatform[]) {
      if (!has(searchProviders[provider].name)) continue
      for (const keyword of keywords) {
        const params = new URLSearchParams({ platform: provider, q: keyword, period: topic.period, sort: topic.sort })
        jobs.push({ key: `search:${provider}:${keyword}`, run: signal => getJSON(`/api/topic-search?${params}`, signal) })
      }
    }
    for (const id of topicFeedSources(ordered, includeExisting).filter(id => !subscriptions.includes(id))) jobs.push({ key: `source:${id}`, run: signal => getJSON(`/api/s?id=${encodeURIComponent(id)}`, signal) })
    activeJobs.current = { jobs, controller, fingerprint }
    setTotal(jobs.length)
    void runTopicJobs(jobs, controller.signal, result => setResults(previous => ({ ...previous, [result.key]: result }))).finally(() => {
      if (!controller.signal.aborted) setRunning(false)
    })
    return () => controller.abort()
  }, [fingerprint, refresh, termCount, includeExisting, webEnabled, webTarget])
  const responses = Object.values(results).flatMap(r => r.status === "success" ? r.value.responses : [])
  const now = Date.now()
  const visiblePlatformIds = topicPlatformsWithContent(responses, topic, query, now)
  const activePlatform = platform === "all" || visiblePlatformIds.includes(platform) ? platform : "all"
  useEffect(() => {
    if (platform !== activePlatform) setPlatform(activePlatform)
  }, [platform, activePlatform])
  const matched = filterTopicEntries(mergeTopicEntries(responses, activePlatform), topic, now)
  const known = matched.known.filter(entry => topicTextMatches(entry, query))
  const unknown = matched.unknown.filter(entry => topicTextMatches(entry, query))
  const webResults = Object.entries(results).filter(([key]) => key.startsWith("web:"))
  const webCached = webResults.some(([, r]) => r.status === "success" && r.value.web?.status === "cache")
  const urlsFor = (prefix: string) => new Set(Object.entries(results).flatMap(([key, value]) => key.startsWith(prefix) && value.status === "success" ? value.value.responses.flatMap(r => r.items.map(i => `${r.id}:${i.url}`)) : []))
  const searchURLs = urlsFor("search:")
  const webURLs = urlsFor("web:")
  const row = (entry: FeedEntry, index: number) => {
    const web = webURLs.has(`${entry.sourceId}:${entry.item.url}`) && entry.item.extra?.info?.toString().includes("博查索引")
    const search = searchURLs.has(`${entry.sourceId}:${entry.item.url}`)
    const subtitle = web ? "公开网页索引" : search ? Object.values(searchProviders).find(p => p.name === sources[entry.sourceId].name)?.label : undefined
    return <NewsRow key={entry.key} entry={entry} index={index} followed={isFocused(entry.sourceId)} onFollow={() => toggleFocus(entry.sourceId)} contextLabel={web ? "跨站搜索 · 博查" : search ? "主题搜索" : (topicSubscriptionSources as readonly SourceID[]).includes(entry.sourceId) ? "最新资讯匹配" : "现有资讯匹配"} timeOverride={topicEntryTime(entry, !!web || search)} subtitleOverride={subtitle} />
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
          <button type="button" className={`all-platforms${activePlatform === "all" ? " active" : ""}`} onClick={() => setPlatform("all")}>全部平台</button>
          <div className="platform-bar" aria-label="可滚动主题平台列表">
            {visiblePlatformIds.map(id => (
              <SortableButton
                key={id}
                id={id}
                group={`topic-${topic.id}`}
                items={visiblePlatformIds}
                active={activePlatform === id}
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
          <strong>主题搜索与资讯订阅</strong>
          <label>
            <input type="checkbox" checked={includeExisting} onChange={e => setIncludeExisting(e.target.checked)} />
            {" "}
            同时匹配其他平台现有资讯
          </label>
        </div>
        <div className="topic-web-search" aria-label="跨站搜索服务">
          <strong>跨站搜索 · 博查网页索引</strong>
          <p role="status">{webConfig === undefined ? "正在检查服务状态" : webConfig === null ? "跨站搜索服务状态暂不可用，站内搜索仍可使用" : !webEnabled ? "跨站搜索尚未开通，站内搜索仍可使用" : `${webCached ? "本次跨站查询未全部成功，部分结果使用旧缓存" : searchProgressLabel(webResults.map(([, r]) => r), Math.min(termCount, topic.include.length))} · ${webTarget === "all" ? "搜索主题所选平台范围" : `仅搜索${sources[webTarget].name}`}`}</p>
          <p>搜索已收录的公开页面，每词最多50条；不等于完整站内搜索，也不保证每个平台都有结果。可单独搜索当前平台，或在主题设置中选择网站范围。</p>
          {webEnabled && activePlatform !== "all" && <button type="button" className="topic-retry" disabled={running || webTarget === activePlatform} onClick={() => setWebTarget(activePlatform)}>跨站搜索当前平台</button>}
          {webEnabled && webTarget !== "all" && <button type="button" className="topic-retry" disabled={running} onClick={() => setWebTarget("all")}>恢复主题搜索范围</button>}
          {webResults.map(([key, r]) => r.status === "error" ? <p className="topic-search-error" key={key}>{`${key.slice(4)}：${r.message}`}</p> : null)}
          {webResults.map(([key, r]) => r.status === "success" && r.value.web?.status === "cache" ? <p className="topic-search-error" key={key}>{`${key.slice(4)}：${webReplyLabel(r.value.web)}`}</p> : null)}
        </div>
        <p>已接入AMZ123、华尔街见闻文章、GitHub项目，以及独立RSSHub提供的微博关键词、百度网页和贴吧帖子搜索。</p>
        <p>雨果跨境、跨境知道、Marketplace Pulse、商务部政策在主题选中范围内自动获取最新资讯，按关键词匹配；这部分不是全站搜索。英文原文可使用 Amazon、TikTok 等英文关键词。</p>
        <p>百度返回网页结果，已过滤识别出的推广链接；缺少发布日期的内容单独列出。B站主动搜索尚未通过测试，知乎主动搜索待授权，仍可前往平台搜索。</p>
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
              const cached = searches.some(([, r]) => r.status === "success" && r.value.responses.some(v => v.status === "cache"))
              const webCount = webResults.flatMap(([, r]) => r.status === "success" ? r.value.responses : []).filter(r => sources[r.id].name === name).reduce((n, r) => n + r.items.length, 0)
              const link = platformSearchLink(id, topic.include[0])
              return (
                <div key={id}>
                  <strong>{name}</strong>
                  <span>
                    {provider ? `${searchProviders[provider].label} · ${searchProgressLabel(searches.map(([, r]) => r), Math.min(termCount, topic.include.length))}` : (topicSubscriptionSources as readonly SourceID[]).includes(id) ? "最新资讯订阅 · 按主题匹配，非全站搜索" : name === "知乎" ? "主动搜索待官方授权" : name === "哔哩哔哩" ? "主动搜索测试尚未通过" : "尚未接入主动搜索"}
                    {cached && " · 搜索缓存"}
                    {webEnabled && ` · 本轮跨站索引返回${webCount}条`}
                    {" "}
                    ·
                    {" "}
                    {rows.length ? rows.every(([, r]) => r.status === "error") ? "现有资讯暂不可用" : "已获取现有资讯" : topicFeedSources([id], includeExisting).length && running ? "现有资讯排队中" : "未获取现有资讯"}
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
          <h2>{includeExisting || topicFeedSources(ids, false).length ? "主题搜索与资讯匹配" : "主动搜索结果"}</h2>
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
            <h3>{!platformIds.length ? "当前主题尚未选择可用平台" : running ? "正在查找相关内容" : "暂未找到匹配内容"}</h3>
            <p>{!platformIds.length ? "原先选择的来源可能已停用，请点击调整主题重新选择平台。关键词与其他设置已保留。" : activePlatform !== "all" && !Object.values(searchProviders).some(p => p.name === sources[activePlatform].name) && !webEnabled ? "该平台的站内搜索尚未接入，跨站搜索待开通；可打开站外搜索，或勾选上方现有资讯匹配。" : "可调整包含词、排除词、平台或时间范围；搜到的文章也可能因日期或排除词被过滤。搜索失败和没有匹配会分别显示在平台状态中。"}</p>
            <button type="button" className="primary-button" onClick={edit}>调整主题</button>
          </div>
        )}
        {(known.length > visible || unknown.length > visible) && <div className="load-more"><button type="button" onClick={() => setVisible(n => n + 20)}>展开更多匹配内容</button></div>}
      </main>
    </section>
  )
}
