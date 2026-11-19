import type { ColumnID, SourceID } from "@shared/types"
import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { useAtomValue } from "jotai"
import { sources } from "@shared/sources"
import { getViewSources, hottestPrioritySources, mergeNews, navigation } from "@shared/portal"
import type { PortalLayout } from "@shared/portal-layout"
import type { Topic } from "@shared/topic"
import { emptyLayout, layoutSources, moveItem, validateLayout } from "@shared/portal-layout"
import { FeedSkeleton, NewsRow } from "./feed"
import { usePortalNews } from "./use-news"
import { PortalDialog } from "./dialog"
import { LayoutDialog, SortableButton } from "./layout"
import type { LayoutEditor } from "./layout"
import { ColumnChoiceDialog, TopicDialog } from "./topics"
import { TopicFeed } from "./topic-feed"
import { CommerceDirectory } from "./commerce"
import { ProductResearch } from "./product-research"
import { AmazonRankings } from "./amazon-rankings"
import { SupplyDirectory } from "./supply-sites"
import { TransportDirectory } from "./transport-sites"
import { StoreGuides } from "./store-guides"
import { Intelligence } from "./intelligence"
import { ExchangeTools } from "./exchange"
import { useTopics } from "./use-topics"
import { useAccount } from "~/hooks/useAccount"
import { useDark } from "~/hooks/useDark"
import { useFocus } from "~/hooks/useFocus"
import { focusSourcesAtom } from "~/atoms"
import { AccountButton, AccountDialog, AccountStatus } from "~/components/account"
import "./portal.css"

const titles: Record<ColumnID, string> = { hottest: "今日热点", realtime: "实时快讯", tech: "科技资讯", finance: "财经动态", china: "国内热点", world: "国际视野", focus: "我的关注", updated: "来源更新", sports: "体育资讯" }
const defaultLayout = emptyLayout()

export function Portal({ column, directory, amazonRankings = false }: { column: ColumnID, amazonRankings?: boolean, directory?: "platforms" | "research" | "supplies" | "transport" | "guides" | "intelligence" | "tools" }) {
  const account = useAccount()
  const navigate = useNavigate()
  const isHome = useRouterState({ select: state => state.location.pathname === "/" })
  const layout = account.preferences.layout ?? defaultLayout
  const canCustomize = account.status === "guest" || account.status === "authenticated"
  const [editor, setEditor] = useState<LayoutEditor | null>(null)
  const [notice, setNotice] = useState("")
  const topics = useTopics()
  const [columnChoice, setColumnChoice] = useState(false)
  const [topicEditor, setTopicEditor] = useState<Topic | "new" | null>(null)
  const [topicRefresh, setTopicRefresh] = useState(0)
  const currentTopic = !isHome && !directory && column === "hottest" ? topics.settings.topics.find(t => t.id === topics.settings.activeId) : undefined
  const currentModule = !isHome && !directory && column === "hottest" ? layout.modules.find(m => m.id === layout.activeModule) : undefined
  const pageTitle = amazonRankings ? "亚马逊每日榜单" : directory === "tools" ? "汇率换算" : directory === "intelligence" ? "情报助手" : directory === "guides" ? "开店指南" : directory === "transport" ? "跨境运输" : directory === "supplies" ? "货源网站" : directory === "research" ? "选品分析" : directory ? "跨境平台" : currentTopic?.name ?? currentModule?.name ?? titles[column]
  const [platform, setPlatform] = useState<SourceID>()
  const [query, setQuery] = useState("")
  const [visible, setVisible] = useState(20)
  const [dialog, setDialog] = useState<"about" | "sources" | null>(null)
  const focusSources = useAtomValue(focusSourcesAtom)
  const { isFocused, toggleFocus } = useFocus()
  const { isDark, toggleDark } = useDark()
  const defaults = useMemo(() => getViewSources(column, focusSources), [column, focusSources])
  const baseIds = useMemo(() => currentModule ? currentModule.sources : column === "focus" ? defaults : layoutSources(column, defaults, layout), [column, defaults, layout, currentModule])
  const activePlatform = platform ?? baseIds[0]
  const feedIds = activePlatform ? [activePlatform] : []
  const requestIds = directory || currentTopic ? [] : feedIds
  const { byId, refreshing, refresh, refreshSource } = usePortalNews(requestIds)
  const responses = feedIds.flatMap(id => byId.get(id)?.data ? [byId.get(id)!.data!] : [])
  const entries = mergeNews(responses, { query, sortByTime: column === "realtime" })
  const loading = feedIds.some(id => byId.get(id)?.isPending)
  const failed = feedIds.filter(id => byId.get(id)?.isError)
  const tabs = activePlatform && !baseIds.includes(activePlatform) ? [activePlatform, ...baseIds] : baseIds
  const date = new Date().toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric" })
  useEffect(() => {
    document.title = `京漫跨境沙龙 · ${pageTitle}`
  }, [pageTitle])
  useEffect(() => {
    setEditor(null)
    setTopicEditor(null)
    setColumnChoice(false)
  }, [account.user?.account.id])
  const saveLayout = (next: PortalLayout) => {
    if (!canCustomize) return
    void account.updatePreferences({ layout: validateLayout(next) })
    setNotice(account.user ? "自定义设置已更新，请留意账号同步提示" : "自定义设置已保存")
  }
  const clearModule = () => {
    try {
      topics.deactivate()
    } catch {
      setNotice("主题选择暂未保存，请检查浏览器存储空间")
    }
    setPlatform(undefined)
    setQuery("")
    setVisible(20)
    if (!layout.activeModule || !canCustomize) return
    const next = { ...layout }
    delete next.activeModule
    saveLayout(next)
  }
  const movePlatform = (from: string, to: string, edge: "before" | "after") => {
    const order = moveItem(baseIds, from as SourceID, to as SourceID, edge)
    if (column === "focus") {
      void account.updatePreferences({ focus: order })
      setNotice("关注平台顺序已保存")
      return
    }
    saveLayout(currentModule
      ? { ...layout, modules: layout.modules.map(m => m.id === currentModule.id ? { ...m, sources: order } : m) }
      : { ...layout, views: { ...layout.views, [column]: order } })
  }
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark)
  }, [isDark])
  useEffect(() => {
    setVisible(20)
  }, [query, activePlatform])

  return (
    <div className={`portal-shell${directory ? " commerce-page" : ""}`}>
      <a href="#news-content" className="skip-link">{directory === "tools" ? "跳到常用工具" : directory === "intelligence" ? "跳到情报助手" : directory === "guides" ? "跳到开店指南" : directory === "transport" ? "跳到跨境运输" : directory === "supplies" ? "跳到货源网站" : directory === "research" ? "跳到选品分析" : directory ? "跳到站点导航" : "跳到资讯内容"}</a>
      <aside className="portal-sidebar">
        <Link to="/" className="portal-brand" aria-label="京漫跨境沙龙首页" onClick={clearModule}>
          <img src="/icon.svg" alt="" />
          <span>
            <strong>京漫跨境沙龙</strong>
            <small>看见正在发生的事</small>
          </span>
        </Link>
        <nav aria-label="主导航" className="sidebar-nav">
          <Link to="/c/$column" params={{ column: "hottest" }} onClick={clearModule} className={`sidebar-link ${!directory && column === "hottest" && !currentModule && !currentTopic ? "active" : ""}`} aria-current={!directory && column === "hottest" && !currentModule && !currentTopic ? "page" : undefined}>
            <span className="i-ph:house-fill" aria-hidden="true" />
            <span>今日热点</span>
          </Link>
          <Link to="/intelligence" className={`sidebar-link commerce-sidebar${directory === "intelligence" ? " active" : ""}`} aria-current={directory === "intelligence" ? "page" : undefined}>
            <span className="i-ph:sparkle" aria-hidden="true" />
            <span>情报助手</span>
          </Link>
          <Link to="/selection" className={`sidebar-link commerce-sidebar${directory === "platforms" ? " active" : ""}`} aria-current={directory === "platforms" ? "page" : undefined}>
            <span className="i-ph:storefront" aria-hidden="true" />
            <span>跨境平台</span>
          </Link>
          <Link to="/store-guides" className={`sidebar-link commerce-sidebar${directory === "guides" ? " active" : ""}`} aria-current={directory === "guides" ? "page" : undefined}>
            <span className="i-ph:book-open" aria-hidden="true" />
            <span>开店指南</span>
          </Link>
          <Link to="/product-research" className={`sidebar-link commerce-sidebar${directory === "research" ? " active" : ""}`} aria-current={directory === "research" ? "page" : undefined}>
            <span className="i-ph:chart-bar" aria-hidden="true" />
            <span>选品分析</span>
          </Link>
          <Link to="/supply-sites" className={`sidebar-link commerce-sidebar${directory === "supplies" ? " active" : ""}`} aria-current={directory === "supplies" ? "page" : undefined}>
            <span className="i-ph:package" aria-hidden="true" />
            <span>货源网站</span>
          </Link>
          <Link to="/transport" className={`sidebar-link commerce-sidebar${directory === "transport" ? " active" : ""}`} aria-current={directory === "transport" ? "page" : undefined}>
            <span className="i-ph:truck" aria-hidden="true" />
            <span>跨境运输</span>
          </Link>
          <Link to="/tools" className={`sidebar-link commerce-sidebar${directory === "tools" ? " active" : ""}`} aria-current={directory === "tools" ? "page" : undefined}>
            <span className="i-ph:toolbox" aria-hidden="true" />
            <span>常用工具</span>
          </Link>
          {navigation.filter(item => item.id !== "hottest").map(item => (
            <Link key={item.id} to="/c/$column" params={{ column: item.id }} onClick={clearModule} className={`sidebar-link ${!directory && column === item.id && !currentModule && !currentTopic ? "active" : ""}`} aria-current={!directory && column === item.id && !currentModule && !currentTopic ? "page" : undefined}>
              <span className={item.icon} aria-hidden="true" />
              <span>{item.label}</span>
              {item.id === "focus" && focusSources.length > 0 && <small>{focusSources.length}</small>}
            </Link>
          ))}
          <div className="custom-sidebar">
            {layout.modules.length > 0 && <p className="custom-sidebar-title">我的栏目</p>}
            {layout.modules.map(module => (
              <div className="custom-sidebar-row" key={module.id}>
                <SortableButton
                  id={module.id}
                  group="sidebar-modules"
                  items={layout.modules.map(m => m.id)}
                  className="sidebar-link"
                  vertical
                  enabled={canCustomize}
                  active={!currentTopic && currentModule?.id === module.id}
                  onMove={(from, to, edge) => {
                    const order = moveItem(layout.modules.map(m => m.id), from, to, edge)
                    saveLayout({ ...layout, modules: order.map(id => layout.modules.find(m => m.id === id)!) })
                  }}
                  onClick={() => {
                    if (!canCustomize) return
                    topics.deactivate()
                    void account.updatePreferences({ column: "hottest", layout: { ...layout, activeModule: module.id } })
                    setPlatform(undefined)
                    setQuery("")
                    setVisible(20)
                    void navigate({ to: "/c/$column", params: { column: "hottest" } })
                  }}
                >
                  <span className="i-ph:squares-four" aria-hidden="true" />
                  <span>{module.name}</span>
                </SortableButton>
                <button type="button" className="module-edit icon-button" disabled={!canCustomize} aria-label={`编辑${module.name}栏目`} onClick={() => setEditor({ kind: "module", id: module.id })}><span className="i-ph:pencil-simple" /></button>
              </div>
            ))}
            <button type="button" className="sidebar-link add-module" disabled={!canCustomize || (layout.modules.length >= 12 && topics.settings.topics.length >= 12)} onClick={() => setColumnChoice(true)}>
              <span className="i-ph:plus-circle" aria-hidden="true" />
              <span>添加栏目</span>
            </button>
            {topics.settings.topics.length > 0 && <p className="custom-sidebar-title">我的主题 · 本机</p>}
            {topics.settings.topics.map(topic => (
              <div key={topic.id} className="custom-sidebar-row">
                <button
                  type="button"
                  className={`sidebar-link${currentTopic?.id === topic.id ? " active" : ""}`}
                  onClick={() => {
                    try {
                      topics.save({ ...topics.settings, activeId: topic.id })
                      setQuery("")
                      void navigate({ to: "/c/$column", params: { column: "hottest" } })
                    } catch {
                      setNotice("主题选择未保存，请检查浏览器存储空间")
                    }
                  }}
                >
                  <span className="i-ph:funnel" />
                  <span>{topic.name}</span>
                </button>
                <button type="button" className="module-edit icon-button" aria-label={`编辑${topic.name}主题`} onClick={() => setTopicEditor(topic)}><span className="i-ph:pencil-simple" /></button>
              </div>
            ))}
          </div>
        </nav>
        <div className="sidebar-bottom">
          <button type="button" onClick={() => setDialog("sources")}>
            <span aria-hidden="true" className="i-ph:info" />
            信息来源
          </button>
          <button type="button" onClick={() => setDialog("about")}>
            <span aria-hidden="true" className="i-ph:article" />
            关于我们
          </button>
          <div className="sidebar-note">
            <span className="live-dot" />
            {" "}
            与世界保持连接
          </div>
        </div>
      </aside>

      <div className="portal-main">
        <header className="portal-header">
          <div className="page-heading">
            <h1>{pageTitle}</h1>
            <time>{date}</time>
          </div>
          <div className="header-actions">
            {!amazonRankings && directory !== "intelligence" && directory !== "tools" && (
              <label className="portal-search">
                <span className="i-ph:magnifying-glass" aria-hidden="true" />
                <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={directory === "guides" ? "搜索平台、入门或收款教程" : directory === "transport" ? "搜索企业、国家或服务" : directory === "supplies" ? "搜索货源网站或类型" : directory === "research" ? "搜索工具、国家或平台" : directory ? "搜索国家、平台或工具" : "搜索资讯或平台"} aria-label={directory === "guides" ? "搜索开店指南" : directory === "transport" ? "搜索跨境运输企业" : directory === "supplies" ? "搜索货源网站" : directory === "research" ? "搜索选品分析工具" : directory ? "搜索电商国家、平台或工具" : "搜索当前资讯或平台"} />
              </label>
            )}
            {!directory && (
              <button
                type="button"
                className="refresh-button"
                disabled={!currentTopic && refreshing}
                onClick={() => {
                  if (currentTopic) setTopicRefresh(n => n + 1)
                  else void refresh()
                }}
              >
                <span aria-hidden="true" className={`i-ph:arrow-clockwise ${refreshing ? "is-spinning" : ""}`} />
                <span>{!currentTopic && refreshing ? "更新中" : "刷新"}</span>
              </button>
            )}
            <button type="button" className="icon-button theme-toggle" onClick={toggleDark} aria-label={isDark ? "切换浅色模式" : "切换深色模式"} title={isDark ? "切换浅色模式" : "切换深色模式"}><span aria-hidden="true" className={isDark ? "i-ph:sun" : "i-ph:moon"} /></button>
            <AccountButton />
          </div>
        </header>
        <AccountStatus />

        {directory
          ? directory === "tools" ? <ExchangeTools /> : directory === "intelligence" ? <Intelligence /> : directory === "guides" ? <StoreGuides query={query} clearSearch={() => setQuery("")} /> : directory === "transport" ? <TransportDirectory query={query} clearSearch={() => setQuery("")} /> : directory === "supplies" ? <SupplyDirectory query={query} clearSearch={() => setQuery("")} /> : directory === "research" ? (amazonRankings ? <AmazonRankings /> : <ProductResearch query={query} clearSearch={() => setQuery("")} />) : <CommerceDirectory query={query} clearSearch={() => setQuery("")} />
          : currentTopic
            ? (
                <TopicFeed
                  key={currentTopic.id}
                  topic={currentTopic}
                  query={query}
                  refresh={topicRefresh}
                  edit={() => setTopicEditor(currentTopic)}
                  change={(topic) => {
                    try {
                      topics.save({ ...topics.settings, topics: topics.settings.topics.map(t => t.id === topic.id ? topic : t) })
                    } catch {
                      setNotice("主题顺序未保存，请重试")
                    }
                  }}
                />
              )
            : (
                <>
                  <div className="platform-toolbar">
                    <div className="platform-filters" aria-label="平台筛选">
                      <div className="platform-bar" aria-label="可滚动平台列表">
                        {tabs.map(id => (
                          <SortableButton id={id} group={`platforms-${currentModule?.id ?? column}`} items={baseIds} enabled={canCustomize && baseIds.includes(id)} key={id} active={activePlatform === id} onMove={movePlatform} onClick={() => setPlatform(id)}>
                            {sources[id].name}
                            {tabs.filter(other => sources[other].name === sources[id].name).length > 1 ? ` · ${sources[id].title ?? "资讯"}` : ""}
                          </SortableButton>
                        ))}
                        <button type="button" className="more-sources" aria-label="查看全部信息来源" onClick={() => setDialog("sources")}><span aria-hidden="true" className="i-ph:dots-three" /></button>
                      </div>
                    </div>
                    <button type="button" className="customize-platforms" disabled={!canCustomize} onClick={() => setEditor(currentModule ? { kind: "module", id: currentModule.id } : { kind: "platforms" })}>
                      <span className="i-ph:sliders-horizontal" aria-hidden="true" />
                      管理平台
                    </button>
                  </div>
                  <p className="layout-hint" role="status">{notice || "拖动平台调整顺序，选择你想看的内容"}</p>

                  <div className="portal-content-grid portal-feed-only">
                    <main className="portal-panel feed-panel" id="news-content" tabIndex={-1}>
                      <div className="feed-heading">
                        <h2>{column === "focus" ? "关注动态" : column === "realtime" ? "最新动态" : "热点速览"}</h2>
                        <span className="feed-count">{responses.length > 0 ? `${entries.length} 条资讯` : loading ? "连接信息源" : "浏览公开资讯"}</span>
                      </div>
                      <div className="source-status-strip" aria-live="polite">
                        {feedIds.map((id) => {
                          const state = byId.get(id)
                          return (
                            <button
                              key={id}
                              type="button"
                              disabled={!state?.isError || state.isFetching}
                              onClick={() => {
                                void refreshSource(id)
                              }}
                              className={`source-status ${state?.isError ? "source-error" : state?.isPending ? "source-loading" : "source-ready"}`}
                              title={state?.isError ? "暂时无法更新，点击重试" : state?.data?.stale ? "来源暂时无法更新，显示此前保存的资讯" : state?.data?.status === "cache" ? "正在显示缓存内容" : "来源更新状态"}
                            >
                              <span />
                              {sources[id].name}
                              <span className="status-description">{state?.isError ? state.data ? "更新失败 · 旧缓存" : "暂不可用 ↻" : state?.isPending ? "连接中" : state?.isFetching ? "后台更新中" : state?.data?.stale ? "更新失败 · 旧缓存" : state?.data?.status === "cache" ? "缓存" : ""}</span>
                            </button>
                          )
                        })}
                      </div>
                      {entries.length > 0
                        ? <div className="news-stream">{entries.slice(0, visible).map((entry, index) => <NewsRow key={entry.key} entry={entry} index={index} followed={isFocused(entry.sourceId)} onFollow={() => toggleFocus(entry.sourceId)} />)}</div>
                        : loading
                          ? <FeedSkeleton />
                          : (
                              <div className="feed-empty">
                                <span className={column === "focus" && !baseIds.length ? "i-ph:star" : "i-ph:newspaper"} aria-hidden="true" />
                                <h3>{query.trim() ? "没有找到匹配的资讯" : column === "focus" && !baseIds.length ? "从关注感兴趣的平台开始" : "这些来源暂时没有可用内容"}</h3>
                                <p>{query.trim() ? "搜索范围为当前已加载的资讯与平台，可尝试其他关键词。" : !baseIds.length ? "在管理平台中选择想看的来源，也可以恢复默认设置。" : "上游平台可能正在调整或限制访问，稍后可以重试。"}</p>
                                <button
                                  className="primary-button"
                                  type="button"
                                  onClick={() => {
                                    if (query.trim()) setQuery("")
                                    else if (!baseIds.length) setEditor(currentModule ? { kind: "module", id: currentModule.id } : { kind: "platforms" })
                                    else void refresh()
                                  }}
                                >
                                  {query.trim() ? "清除搜索" : !baseIds.length ? "选择平台" : "重新获取"}
                                </button>
                              </div>
                            )}
                      {entries.length > visible && (
                        <div className="load-more">
                          <button type="button" onClick={() => setVisible(count => count + 20)}>
                            展开更多资讯
                            <span aria-hidden="true">↓</span>
                          </button>
                          <span>
                            已展示
                            {Math.min(visible, entries.length)}
                            {" "}
                            /
                            {entries.length}
                            {" "}
                            条
                          </span>
                        </div>
                      )}
                      {failed.length > 0 && entries.length > 0 && <p className="feed-notice">部分来源暂时无法更新，其他资讯仍可正常浏览。</p>}
                    </main>
                  </div>
                </>
              )}
        <footer className="portal-footer">
          <span>{directory === "tools" ? "汇率工具 · 站内换算，银行入口直达官方发布页" : directory === "intelligence" ? "情报助手 · 点击标题阅读原文" : directory === "guides" ? "开店指南 · 点击入口前往 AMZ123 原指南" : directory === "transport" ? "跨境运输导航 · 点击入口前往网站或资料页" : directory === "supplies" ? "货源网站导航 · 点击入口前往原网站" : directory === "research" ? "选品工具导航 · 点击入口前往原网站" : directory ? "官方电商网站导航 · 点击入口前往原网站" : "资讯来源于各平台公开信息 · 点击标题阅读原文"}</span>
          <span>
            京漫跨境沙龙 ©
            {new Date().getFullYear()}
            {" "}
            ·
            <a href="https://github.com/newsnext/newsnow" target="_blank" rel="noopener noreferrer">基于 NewsNow</a>
            {" "}
            ·
            <a href="https://github.com/newsnext/newsnow/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT</a>
          </span>
        </footer>
      </div>
      <AccountDialog />
      {columnChoice && (
        <ColumnChoiceDialog
          close={() => setColumnChoice(false)}
          choose={(kind) => {
            setColumnChoice(false)
            if (kind === "topic") setTopicEditor("new")
            else setEditor({ kind: "module" })
          }}
        />
      )}
      {topicEditor && (
        <TopicDialog
          topic={topicEditor === "new" ? undefined : topicEditor}
          settings={topics.settings}
          close={() => setTopicEditor(null)}
          save={(next) => {
            topics.save(next)
            setQuery("")
            setNotice("主题已保存在当前浏览器")
            void navigate({ to: "/c/$column", params: { column: "hottest" } })
          }}
        />
      )}
      {editor && canCustomize && (
        <LayoutDialog
          editor={editor}
          layout={layout}
          column={column}
          defaults={defaults}
          close={() => setEditor(null)}
          save={(next) => {
            if (column === "focus" && editor.kind === "platforms") {
              void account.updatePreferences({ focus: next.views.focus ?? defaults })
              setNotice("关注平台已保存")
            } else {
              saveLayout(next)
            }
            setEditor(null)
            setPlatform(undefined)
            setQuery("")
          }}
        />
      )}
      {dialog && (
        <PortalDialog
          kind={dialog}
          allowedSources={!directory && column === "hottest" && !currentModule && !currentTopic ? hottestPrioritySources : undefined}
          close={() => setDialog(null)}
          followed={isFocused}
          toggleFollow={toggleFocus}
          select={(id) => {
            setPlatform(id)
            setQuery("")
            setDialog(null)
            window.scrollTo({ top: 0, behavior: "smooth" })
          }}
        />
      )}
    </div>
  )
}
