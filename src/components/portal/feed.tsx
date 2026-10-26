import type { SourceID } from "@shared/types"
import { useEffect, useState } from "react"
import { sources } from "@shared/sources"
import { articleDateLabel, articleImage, articleSummary, timeLabel } from "@shared/portal"
import type { FeedEntry } from "@shared/portal"
import { useAccount } from "~/hooks/useAccount"

export function SourceIcon({ id, className = "" }: { id: SourceID, className?: string }) {
  return (
    <img
      className={`source-icon ${className}`}
      src={`/icons/${id.split("-")[0]}.png`}
      alt=""
      loading="lazy"
      onError={(event) => {
        if (!event.currentTarget.src.endsWith("/icons/default.png")) event.currentTarget.src = "/icons/default.png"
      }}
    />
  )
}

function NewsThumbnail({ entry, caption = "热点直达" }: { entry: FeedEntry, caption?: string }) {
  const image = articleImage(entry.item)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setFailed(false)
    setLoaded(false)
  }, [image])
  return (
    <div className="news-thumbnail" aria-hidden="true">
      <div className="thumbnail-source">
        <SourceIcon id={entry.sourceId} />
        <span>{sources[entry.sourceId].name}</span>
        <span className="thumbnail-caption">{caption}</span>
      </div>
      {image && !failed && (
        <img
          className={`article-image ${loaded ? "is-loaded" : ""}`}
          src={image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth < 120 || event.currentTarget.naturalHeight < 70) setFailed(true)
            else setLoaded(true)
          }}
        />
      )}
    </div>
  )
}

export function NewsRow({ entry, index, followed, onFollow, contextLabel, timeOverride, subtitleOverride }: { entry: FeedEntry, index: number, followed: boolean, onFollow: () => void, contextLabel?: string, timeOverride?: string, subtitleOverride?: string }) {
  const { recordReading } = useAccount()
  const record = () => {
    void recordReading({ sourceId: entry.sourceId, title: entry.item.title, url: entry.item.url })
  }
  const source = sources[entry.sourceId]
  const summary = articleSummary(entry.item)
  const published = timeLabel(entry.item.pubDate)
  return (
    <article className="news-row">
      <span className={`news-number ${index < 3 ? "leading-rank" : ""}`}>{String(index + 1).padStart(2, "0")}</span>
      <a
        className="news-link"
        href={entry.item.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={record}
        onAuxClick={(event) => {
          if (event.button === 1) record()
        }}
      >
        <NewsThumbnail entry={entry} caption={subtitleOverride ? "搜索结果" : undefined} />
        <div className="news-copy">
          <div className="news-source">
            <SourceIcon id={entry.sourceId} />
            <span>{source.name}</span>
            {(subtitleOverride ?? entry.item.extra?.publisher ?? source.title) && <span className="source-subtitle">{subtitleOverride ?? entry.item.extra?.publisher ?? source.title}</span>}
          </div>
          <h2>{entry.item.title}</h2>
          {summary && <p className="news-summary">{summary}</p>}
          <div className="news-meta">
            <span>{({ china: "国内", world: "国际", tech: "科技", finance: "财经", sports: "体育" } as Record<string, string>)[source.column ?? ""] ?? "热点"}</span>
            <span>{timeOverride ?? articleDateLabel(entry.item) ?? (published ? `${published} 发布` : `${timeLabel(entry.updatedTime)} 更新`)}</span>
            {contextLabel && <span>{contextLabel}</span>}
            {entry.cached && <span className="cache-label">缓存内容</span>}
            {contextLabel && entry.cached && (
              <span>
                缓存获取于
                {timeLabel(entry.updatedTime)}
              </span>
            )}
            <span className="read-original">
              阅读原文
              <span aria-hidden="true">↗</span>
            </span>
          </div>
        </div>
      </a>
      <button className={`follow-button icon-button ${followed ? "is-followed" : ""}`} type="button" aria-label={`${followed ? "取消关注" : "关注"}${source.name}`} aria-pressed={followed} title={`${followed ? "取消关注" : "关注"}${source.name}`} onClick={onFollow}><span aria-hidden="true" className={followed ? "i-ph:star-fill" : "i-ph:star"} /></button>
    </article>
  )
}

export function FeedSkeleton() {
  return (
    <div className="feed-skeleton" aria-label="正在加载资讯" role="status">
      {Array.from({ length: 4 }, (_, i) => (
        <div className="skeleton-row" key={i}>
          <div />
          <span>
            <i />
            <i />
            <i />
          </span>
        </div>
      ))}
    </div>
  )
}
