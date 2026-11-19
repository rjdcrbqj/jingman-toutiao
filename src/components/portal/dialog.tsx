import type { SourceID } from "@shared/types"
import { useEffect, useRef, useState } from "react"
import { sources } from "@shared/sources"
import { SourceIcon } from "./feed"
import { AccountPrivacy } from "~/components/account"

export function PortalDialog({ kind, close, followed, toggleFollow, select, allowedSources }: { kind: "sources" | "about", close: () => void, followed: (id: SourceID) => boolean, toggleFollow: (id: SourceID) => void, select: (id: SourceID) => void, allowedSources?: readonly SourceID[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [search, setSearch] = useState("")
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const available = Object.entries(sources).filter(([id, source]) => !source.redirect && (!allowedSources || allowedSources.includes(id as SourceID)) && `${source.name} ${source.title ?? ""} ${id}`.toLowerCase().includes(search.toLowerCase()))
  return (
    <dialog
      ref={dialog}
      className="portal-dialog"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-body">
        <div className="panel-heading">
          <h2 id="dialog-title">{kind === "sources" ? "信息来源" : "关于京漫跨境沙龙"}</h2>
          <button type="button" className="icon-button" aria-label="关闭" onClick={close} autoFocus><span className="i-ph:x" /></button>
        </div>
        {kind === "about"
          ? (
              <div className="about-copy">
                <p className="about-tagline">看见正在发生的事</p>
                <p>京漫跨境沙龙汇集各平台的热门资讯与实时动态，为你提供清晰、便捷的阅读入口。点击资讯标题，即可前往原平台阅读完整内容。</p>
                <p>资讯的标题、排名与更新时间由各信息来源提供，可能存在延迟；暂时无法更新的来源会显示状态。</p>
                <AccountPrivacy />
                <p>
                  基于
                  <a href="https://github.com/newsnext/newsnow" target="_blank" rel="noopener noreferrer">NewsNow 开源项目</a>
                  {" "}
                  构建，遵循
                  <a href="https://github.com/newsnext/newsnow/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">MIT 许可证</a>
                  。
                </p>
              </div>
            )
          : (
              <>
                <p className="dialog-description">选择平台查看资讯，点亮星标加入「我的关注」。</p>
                <input type="search" className="dialog-search" aria-label="查找信息来源" placeholder="查找平台或新闻来源" value={search} onChange={event => setSearch(event.target.value)} />
                <div className="source-directory">
                  {available.map(([id, source]) => (
                    <div key={id} className="directory-row">
                      <button type="button" className="directory-source" onClick={() => select(id as SourceID)}>
                        <SourceIcon id={id as SourceID} />
                        <span>
                          {source.name}
                          <small>{source.title ?? "公开资讯"}</small>
                        </span>
                      </button>
                      <button type="button" className={`icon-button ${followed(id as SourceID) ? "is-followed" : ""}`} aria-label={`${followed(id as SourceID) ? "取消关注" : "关注"}${source.name}${source.title ?? ""}`} aria-pressed={followed(id as SourceID)} onClick={() => toggleFollow(id as SourceID)}><span className={followed(id as SourceID) ? "i-ph:star-fill" : "i-ph:star"} /></button>
                    </div>
                  ))}
                </div>
                {!available.length && <p className="widget-empty">没有找到匹配的来源</p>}
              </>
            )}
      </div>
    </dialog>
  )
}
