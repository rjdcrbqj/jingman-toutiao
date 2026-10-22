import { filterSupplySites, supplySites } from "@shared/supply-sites"

export function SupplyDirectory({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const sites = filterSupplySites(query)
  return (
    <main className="commerce-directory supply-directory" id="news-content" tabIndex={-1}>
      <div className="commerce-intro portal-panel">
        <div>
          <p className="commerce-eyebrow">从产品想法，走向货源渠道</p>
          <h2>找到适合你的货源网站</h2>
          <p>批发采购、跨境分销与POD定制，从这里直达平台。</p>
        </div>
        <div className="commerce-intro-count">
          <strong>{supplySites.length}</strong>
          <span>个货源网站</span>
        </div>
      </div>
      <div className="commerce-heading research-heading">
        <h2>货源网站导航</h2>
        <span role="status" aria-live="polite">
          {sites.length}
          {" "}
          个入口
        </span>
      </div>
      {sites.length === 0
        ? (
            <div className="commerce-empty portal-panel">
              <span className="i-ph:magnifying-glass" aria-hidden="true" />
              <h3>没有找到匹配的货源网站</h3>
              <p>试试网站名称，或输入“分销”“POD”等关键词。</p>
              <button type="button" className="primary-button" onClick={clearSearch}>查看全部货源网站</button>
            </div>
          )
        : (
            <section className="commerce-section portal-panel" aria-label="货源网站列表">
              <div className="research-link-grid">
                {sites.map(site => (
                  <a key={site.id} className="research-link supply-link" href={site.url} target="_blank" rel="noopener noreferrer" title={new URL(site.url).hostname} aria-label={`${site.label}（新标签页打开）`}>
                    <span className="research-badge supply-badge" style={{ color: site.color }}>{site.badge}</span>
                    <span className="research-copy">
                      <strong>{site.label}</strong>
                      <span>{site.description}</span>
                    </span>
                    <span className="i-ph:arrow-up-right commerce-external" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          )}
      <p className="commerce-footnote">点击入口在新标签页打开原网站，商品、库存、价格和服务范围以原网站为准。部分功能需登录。</p>
    </main>
  )
}
