import { filterStoreGuides, storeGuides } from "@shared/store-guides"

export function StoreGuides({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const guides = filterStoreGuides(query)
  return (
    <main className="commerce-directory store-guides-directory" id="news-content" tabIndex={-1}>
      <div className="commerce-intro portal-panel">
        <div>
          <p className="commerce-eyebrow">从入门准备，到平台开店</p>
          <h2>跨境开店与运营指南</h2>
          <p>整理 AMZ123 知识大纲中的入门、物流、平台和收款教程，点击直达原指南。</p>
        </div>
        <div className="commerce-intro-count">
          <strong>{storeGuides.length}</strong>
          <span>个指南入口</span>
        </div>
      </div>
      <div className="commerce-heading research-heading">
        <h2>开店指南导航</h2>
        <span role="status" aria-live="polite">
          {guides.length}
          {" "}
          个指南
        </span>
      </div>
      {guides.length === 0
        ? (
            <div className="commerce-empty portal-panel">
              <span className="i-ph:magnifying-glass" aria-hidden="true" />
              <h3>没有找到匹配的指南</h3>
              <p>试试平台名称，或搜索“物流”“收款”“半托管”。</p>
              <button type="button" className="primary-button" onClick={clearSearch}>查看全部开店指南</button>
            </div>
          )
        : (
            <section className="commerce-section portal-panel" aria-label="开店指南列表">
              <div className="research-link-grid">
                {guides.map(guide => (
                  <a key={guide.id} className="research-link store-guide-link" href={guide.url} target="_blank" rel="noopener noreferrer" aria-label={`${guide.label}（新标签页打开）`}>
                    <img className="store-guide-icon" src={guide.icon} alt="" width={36} height={36} loading="lazy" />
                    <span className="research-copy">
                      <strong>{guide.label}</strong>
                      <small className="store-guide-category">{guide.category}</small>
                      <span>{guide.description}</span>
                    </span>
                    <span className="i-ph:arrow-up-right commerce-external" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </section>
          )}
      <p className="commerce-footnote">来源：AMZ123 知识大纲，核对于 2026-10-26。指南在新标签页打开；实际开店及运营要求请以原指南与对应平台最新公告为准。</p>
    </main>
  )
}
