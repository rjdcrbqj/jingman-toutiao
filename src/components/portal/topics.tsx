import { useEffect, useRef, useState } from "react"
import { topicPlatforms, validateTopicSettings } from "@shared/topic"
import type { Topic, TopicSettings } from "@shared/topic"
import type { SourceID } from "@shared/types"

export function ColumnChoiceDialog({ close, choose }: { close: () => void, choose: (kind: "platforms" | "topic") => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="portal-dialog"
      aria-labelledby="column-choice-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="dialog-body">
        <div className="panel-heading">
          <h2 id="column-choice-title">添加栏目</h2>
          <button type="button" className="icon-button" aria-label="关闭栏目选择" onClick={close}><span className="i-ph:x" /></button>
        </div>
        <div className="column-choice">
          <button type="button" onClick={() => choose("platforms")}>
            <strong>平台合集</strong>
            <span>选择平台并手动调整顺序</span>
          </button>
          <button type="button" onClick={() => choose("topic")}>
            <strong>个性化主题</strong>
            <span>自定名称、关键词和排除词，汇总相关内容</span>
          </button>
        </div>
      </div>
    </dialog>
  )
}

export function TopicDialog({ topic, settings, save, close }: { topic?: Topic, settings: TopicSettings, save: (settings: TopicSettings) => void, close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(topic?.name ?? "")
  const [include, setInclude] = useState(topic?.include.join("，") ?? "")
  const [exclude, setExclude] = useState(topic?.exclude.join("，") ?? "")
  const [scope, setScope] = useState<Topic["scope"]>(topic?.scope ?? "all")
  const [platforms, setPlatforms] = useState<SourceID[]>(topic?.platforms ?? [])
  const [period, setPeriod] = useState<Topic["period"]>(topic?.period ?? "7d")
  const [sort, setSort] = useState<Topic["sort"]>(topic?.sort ?? "relevance")
  const [error, setError] = useState("")
  const [find, setFind] = useState("")
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const commit = (remove = false) => {
    try {
      const split = (text: string) => text.split(/[,，;；\n]+/).map(s => s.trim()).filter(Boolean)
      const value: Topic = { id: topic?.id ?? `topic-${crypto.randomUUID()}`, name, include: split(include || name), exclude: split(exclude), scope, platforms, period, sort }
      const topics = remove ? settings.topics.filter(t => t.id !== topic?.id) : topic ? settings.topics.map(t => t.id === topic.id ? value : t) : [...settings.topics, value]
      const next: TopicSettings = { version: 1, topics, ...(!remove ? { activeId: value.id } : settings.activeId !== topic?.id && settings.activeId ? { activeId: settings.activeId } : {}) }
      save(validateTopicSettings(next))
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "主题未保存，请重试")
    }
  }
  return (
    <dialog
      ref={ref}
      className="portal-dialog layout-dialog topic-dialog"
      aria-labelledby="topic-dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <div className="panel-heading">
          <h2 id="topic-dialog-title">{topic ? "编辑个性化主题" : "添加个性化主题"}</h2>
          <button type="button" className="icon-button" aria-label="关闭主题设置" onClick={close}><span className="i-ph:x" /></button>
        </div>
        <p className="dialog-description">按包含词搜索AMZ123、华尔街见闻、GitHub及RSSHub已接入来源；自动匹配所选雨果跨境、跨境知道、Marketplace Pulse和商务部的最新资讯，可另外匹配其他平台已有资讯。订阅匹配不等于全站搜索，主题保存在当前浏览器。</p>
        <label className="topic-field">
          主题名称
          <input autoFocus required maxLength={24} className="dialog-search" value={name} onChange={e => setName(e.target.value)} placeholder="例如：跨境电商、我的AI资讯" />
        </label>
        <label className="topic-field">
          包含关键词
          <textarea className="dialog-search" value={include} onChange={e => setInclude(e.target.value)} placeholder="例如：跨境电商，Temu，独立站。逗号分隔；留空使用主题名称" maxLength={1000} />
        </label>
        <label className="topic-field">
          排除关键词
          <textarea className="dialog-search" value={exclude} onChange={e => setExclude(e.target.value)} placeholder="例如：培训，课程。逗号分隔，可留空" maxLength={1000} />
        </label>
        <div className="topic-options">
          <label className="topic-field">
            时间范围
            <select value={period} onChange={e => setPeriod(e.target.value as Topic["period"])}>
              <option value="24h">近24小时</option>
              <option value="7d">近7天</option>
              <option value="30d">近30天</option>
              <option value="all">不限时间</option>
            </select>
          </label>
          <label className="topic-field">
            内容排序
            <select value={sort} onChange={e => setSort(e.target.value as Topic["sort"])}>
              <option value="relevance">相关优先</option>
              <option value="latest">最新优先</option>
            </select>
          </label>
          <label className="topic-field">
            平台范围
            <select value={scope} onChange={e => setScope(e.target.value as Topic["scope"])}>
              <option value="all">全部已接入平台</option>
              <option value="selected">自行勾选平台</option>
            </select>
          </label>
        </div>
        {scope === "selected" && (
          <section aria-label="主题平台选择">
            <input type="search" className="dialog-search" aria-label="搜索主题平台" value={find} onChange={e => setFind(e.target.value)} placeholder="搜索平台名称" />
            <div className="platform-choices topic-choices">
              {topicPlatforms.filter(p => p.name.toLowerCase().includes(find.toLowerCase())).map(p => (
                <label key={p.id}>
                  <input type="checkbox" checked={platforms.includes(p.id)} onChange={e => setPlatforms(ids => e.target.checked ? [...ids, p.id] : ids.filter(id => id !== p.id))} />
                  <span>{p.name}</span>
                </label>
              ))}
            </div>
          </section>
        )}
        <p className="dialog-description">包含词任一匹配，排除词优先。每类最多20词；每次先搜索前2个词，可继续搜索剩余词。部分平台主动搜索仍受限制，具体状态会在主题页面显示。</p>
        {error && <p className="layout-error" role="alert">{error}</p>}
        <div className="layout-actions">
          {topic && <button type="button" className="layout-delete" onClick={() => commit(true)}>删除主题</button>}
          <span />
          <button type="button" onClick={close}>取消</button>
          <button type="submit" className="primary-button">保存主题</button>
        </div>
      </form>
    </dialog>
  )
}
