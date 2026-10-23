import { filterTransportSites, transportSites } from "@shared/transport-sites"

export function TransportDirectory({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const sites = filterTransportSites(query)
  return (
    <main className="commerce-directory transport-directory" id="news-content" tabIndex={-1}>
      <div className="commerce-intro portal-panel">
        <div>
          <p className="commerce-eyebrow">连接跨境物流与海外仓服务</p>
          <h2>跨境运输与海外仓导航</h2>
          <p>搜索货代企业、海外仓及相关运输服务。</p>
        </div>
        <div className="commerce-intro-count">
          <strong>{transportSites.length}</strong>
          <span>家服务企业</span>
        </div>
      </div>
      <div className="commerce-heading research-heading">
        <h2>跨境运输导航</h2>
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
              <h3>没有找到匹配的企业</h3>
              <p>试试企业名称、国家或服务关键词。</p>
              <button type="button" className="primary-button" onClick={clearSearch}>查看全部跨境运输</button>
            </div>
          )
        : (
            <section className="commerce-section portal-panel" aria-label="跨境运输列表">
              <div className="research-link-grid">
                {sites.map(site => (
                  <a key={site.id} className="research-link transport-link" href={site.url} target="_blank" rel="noopener noreferrer" title={new URL(site.url).hostname} aria-label={`${site.label}（新标签页打开）`}>
                    <span className="research-badge supply-badge">{site.label.slice(0, 2)}</span>
                    <span className="research-copy">
                      <strong>{site.label}</strong>
                      <span>
                        {site.description}
                        {" "}
                        ·
                        {" "}
                        {site.kind === "official" ? "官网" : "资料页"}
                      </span>
                    </span>
                    <span className="i-ph:arrow-up-right commerce-external" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          )}
      <p className="commerce-footnote">部分入口为企业资料页，已在卡片中标明。服务内容及报价以原网站为准。</p>
    </main>
  )
}
