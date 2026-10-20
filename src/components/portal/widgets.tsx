import type { SourceID, SourceResponse } from "@shared/types"
import { sources } from "@shared/sources"
import { Link } from "@tanstack/react-router"
import { mergeNews, timeLabel } from "@shared/portal"
import { useAccount } from "~/hooks/useAccount"

export function Ranking({ id, setId, response, pending, failed, retry }: { id: SourceID, setId: (id: SourceID) => void, response?: SourceResponse, pending: boolean, failed: boolean, retry: () => void }) {
  const { recordReading } = useAccount()
  const tabs = [["baidu", "百度"], ["weibo", "微博"], ["bilibili-hot-search", "B站"]] as const
  const rows = response ? mergeNews([response]).slice(0, 6) : []
  return (
    <section className="portal-panel ranking-panel" aria-labelledby="ranking-title">
      <div className="panel-heading">
        <h2 id="ranking-title">平台热榜</h2>
        <div className="ranking-tabs" aria-label="热榜平台">{tabs.map(([value, label]) => <button type="button" className={id === value ? "active" : ""} aria-pressed={id === value} key={value} onClick={() => setId(value)}>{label}</button>)}</div>
      </div>
      {rows.length > 0
        ? (
            <ol className="rank-list">
              {rows.map((entry, index) => (
                <li key={entry.key}>
                  <span className={index < 3 ? "leading-rank" : ""}>{index + 1}</span>
                  <a
                    href={entry.item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => void recordReading({ sourceId: entry.sourceId, title: entry.item.title, url: entry.item.url })}
                    onAuxClick={(event) => {
                      if (event.button === 1) void recordReading({ sourceId: entry.sourceId, title: entry.item.title, url: entry.item.url })
                    }}
                  >
                    {entry.item.title}
                  </a>
                </li>
              ))}
            </ol>
          )
        : (
            <div className="widget-empty" role="status">
              {pending ? "热榜加载中…" : failed ? "该平台暂时无法更新" : "暂无热榜内容"}
              {failed && <button type="button" className="text-button" onClick={retry}>重新获取</button>}
            </div>
          )}
      {rows.length > 0 && (
        <div className="widget-footnote">
          {response?.status === "cache" ? "缓存于" : "更新于"}
          {" "}
          {timeLabel(response?.updatedTime, true)}
          {" "}
          ·
          {" "}
          {sources[id]?.name}
        </div>
      )}
    </section>
  )
}

export function Timeline({ responses, pending, failed, retry }: { responses: SourceResponse[], pending: boolean, failed: boolean, retry: () => void }) {
  const { recordReading } = useAccount()
  const rows = mergeNews(responses, { sortByTime: true }).slice(0, 5)
  return (
    <section className="portal-panel timeline-panel" aria-labelledby="timeline-title">
      <div className="panel-heading">
        <h2 id="timeline-title">实时快讯</h2>
        <Link to="/c/$column" params={{ column: "realtime" }} className="subtle-link">
          查看更多
          <span aria-hidden="true">›</span>
        </Link>
      </div>
      {rows.length
        ? (
            <ol className="timeline-list">
              {rows.map(entry => (
                <li key={entry.key}>
                  <span className="timeline-dot" />
                  <time>
                    {timeLabel(entry.item.pubDate ?? entry.updatedTime, true)}
                    {!entry.item.pubDate && <small>更新</small>}
                  </time>
                  <div>
                    <a
                      href={entry.item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void recordReading({ sourceId: entry.sourceId, title: entry.item.title, url: entry.item.url })}
                      onAuxClick={(event) => {
                        if (event.button === 1) void recordReading({ sourceId: entry.sourceId, title: entry.item.title, url: entry.item.url })
                      }}
                    >
                      {entry.item.title}
                    </a>
                    <span className="timeline-source">{sources[entry.sourceId]?.name}</span>
                  </div>
                </li>
              ))}
            </ol>
          )
        : (
            <div className="widget-empty" role="status">
              {pending ? "快讯加载中…" : "暂时没有可用快讯"}
              {failed && <button className="text-button" type="button" onClick={retry}>重新获取</button>}
            </div>
          )}
    </section>
  )
}
