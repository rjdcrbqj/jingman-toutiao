import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { filterResearchLinks, researchCategories } from "@shared/product-research"
import type { ResearchCategory } from "@shared/product-research"

export function ProductResearch({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const [category, setCategory] = useState<ResearchCategory | "all">("all")
  const links = filterResearchLinks(category, query)
  return (
    <main className="commerce-directory research-directory" id="news-content" tabIndex={-1}>
      <section className="portal-panel amazon-controls">
        <Link to="/amazon-rankings" className="research-link">
          <span className="research-badge" aria-hidden="true"><span className="i-ph:ranking" /></span>
          <span className="research-copy">
            <strong>亚马逊每日榜单</strong>
            <span>美国站家居畅销榜与新品榜 · 筛选与下载 Excel</span>
          </span>
          <span className="i-ph:arrow-right commerce-external" aria-hidden="true" />
        </Link>
      </section>
      <div className="commerce-platforms research-categories" role="group" aria-label="选品工具分类">
        <button type="button" aria-pressed={category === "all"} className={category === "all" ? "active" : ""} onClick={() => setCategory("all")}>全部工具</button>
        {researchCategories.map(item => <button key={item.id} type="button" aria-pressed={category === item.id} className={category === item.id ? "active" : ""} onClick={() => setCategory(item.id)}>{item.label}</button>)}
      </div>
      <div className="commerce-heading research-heading">
        <h2>选品分析工具导航</h2>
        <span role="status" aria-live="polite">
          {links.length}
          {" "}
          个入口
        </span>
      </div>
      {links.length === 0
        ? (
            <div className="commerce-empty portal-panel">
              <span className="i-ph:magnifying-glass" aria-hidden="true" />
              <h3>没有找到匹配的选品工具</h3>
              <p>试试国家、平台或工具名称，也可以查看全部工具。</p>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setCategory("all")
                  clearSearch()
                }}
              >
                查看全部工具
              </button>
            </div>
          )
        : researchCategories.map((section) => {
            const items = links.filter(link => link.category === section.id)
            if (!items.length) return null
            return (
              <section key={section.id} className="commerce-section portal-panel" aria-labelledby={`research-${section.id}`}>
                <div className="commerce-section-heading">
                  <span className={section.icon} aria-hidden="true" />
                  <div>
                    <h3 id={`research-${section.id}`}>{section.label}</h3>
                    <p>{section.description}</p>
                  </div>
                  <span>{items.length}</span>
                </div>
                <div className="research-link-grid">
                  {items.map(link => (
                    <a key={link.id} className="research-link" href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`${link.label}（新标签页打开）`}>
                      <span className="research-badge" style={{ color: link.color }}>{link.badge}</span>
                      <span className="research-copy">
                        <strong>{link.label}</strong>
                        <span>{link.description}</span>
                        {link.country && <img src={`/flags/${link.country}.svg`} alt="" width="18" height="13" loading="lazy" />}
                      </span>
                      <span className="i-ph:arrow-up-right commerce-external" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </section>
            )
          })}
      <p className="commerce-footnote">点击工具在新标签页打开原网站。部分功能需登录或订阅；这里提供工具导航，具体数据和结果以原网站为准。</p>
    </main>
  )
}
