import { useNavigate, useSearch } from "@tanstack/react-router"
import { useMedia } from "react-use"
import { commercePlatforms, filterCommerceLinks } from "@shared/commerce"
import type { CommerceKind, CommercePlatform } from "@shared/commerce"

const sections: { kind: CommerceKind, title: string, description: string, icon: string }[] = [
  { kind: "market", title: "购物网站", description: "看商品、价格与当地消费偏好", icon: "i-ph:globe" },
  { kind: "seller", title: "卖家后台与入驻", description: "按目标市场进入官方商家入口", icon: "i-ph:storefront" },
  { kind: "tool", title: "官方选品工具", description: "从榜单、趋势与商品研究中发现机会", icon: "i-ph:chart-bar" },
]

export function CommerceDirectory({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const { platform = "all" } = useSearch({ from: "/selection" })
  const navigate = useNavigate({ from: "/selection" })
  const mobile = useMedia("(pointer: coarse), (max-width: 768px)", false)
  function setPlatform(next: CommercePlatform | "all") {
    if (next === platform) return
    if (next === "all" && window.history.state?.commerceParent) {
      window.history.back()
      return
    }
    void navigate({
      search: next === "all" ? {} : { platform: next },
      replace: platform !== "all",
      state: previous => ({ ...previous, commerceParent: next !== "all" && (platform === "all" || Boolean(window.history.state?.commerceParent)) }),
    })
  }
  const current = commercePlatforms.find(item => item.id === platform)
  const links = filterCommerceLinks(platform, query)
  return (
    <main className="commerce-directory" id="news-content" tabIndex={-1}>

      <div className="commerce-platforms" role="group" aria-label="电商平台筛选">
        <button type="button" aria-pressed={platform === "all"} className={platform === "all" ? "active" : ""} onClick={() => setPlatform("all")}>
          <span className="commerce-platform-mark commerce-all">◎</span>
          <span>全部平台</span>
        </button>
        {commercePlatforms.map(item => (
          <button key={item.id} type="button" aria-pressed={platform === item.id} className={platform === item.id ? "active" : ""} onClick={() => setPlatform(item.id)}>
            <span className="commerce-platform-mark" style={{ color: item.color }}>{item.mark}</span>
            <span>{item.name}</span>
          </button>
        ))}
      </div>

      <div className="commerce-heading">
        <div>
          <h2>{current ? `${current.name} · 站点导航` : "全部平台 · 站点导航"}</h2>
          <p>{current?.description ?? "选择平台或搜索国家、中英文名称，快速找到目标市场。"}</p>
        </div>
        <span role="status" aria-live="polite">
          {links.length}
          {" "}
          个入口
        </span>
      </div>
      <p className="commerce-search-hint">
        搜索范围：
        {current?.name ?? "全部平台"}
        。可输入“日本”“US”“Shopee 马来西亚”；跨平台查找请先选择“全部平台”。
      </p>

      {links.length === 0
        ? (
            <div className="commerce-empty portal-panel">
              <span className="i-ph:magnifying-glass" aria-hidden="true" />
              <h3>没有找到匹配的入口</h3>
              <p>试试其他国家名称，或切换到全部平台。</p>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setPlatform("all")
                  clearSearch()
                }}
              >
                查看全部入口
              </button>
            </div>
          )
        : sections.map((section) => {
            const items = links.filter(link => link.kind === section.kind)
            if (!items.length) return null
            return (
              <section key={section.kind} className="commerce-section portal-panel" aria-labelledby={`commerce-${section.kind}`}>
                <div className="commerce-section-heading">
                  <span className={section.icon} aria-hidden="true" />
                  <div>
                    <h3 id={`commerce-${section.kind}`}>{section.title}</h3>
                    <p>{section.description}</p>
                  </div>
                  <span>{items.length}</span>
                </div>
                <div className="commerce-link-grid">
                  {items.map((link) => {
                    const source = commercePlatforms.find(item => item.id === link.platform)!
                    return (
                      <a key={link.id} href={link.url} target={mobile ? "_self" : "_blank"} rel="noopener noreferrer" className="commerce-link" aria-label={`${source.name} ${link.label}${mobile ? "" : "（新标签页打开）"}`}>
                        {link.country
                          ? <img className="commerce-flag" src={`/flags/${link.country}.svg`} alt="" loading="lazy" width="44" height="33" />
                          : <span className="commerce-link-mark" style={{ color: source.color }}>{source.mark}</span>}
                        <span className="commerce-link-copy">
                          <strong>{link.label}</strong>
                          <small>{platform === "all" ? source.name : link.note ?? (section.kind === "seller" ? "官方商家入口" : section.kind === "tool" ? "官方工具" : new URL(link.url).hostname.replace(/^www\./, ""))}</small>
                        </span>
                        <span className="i-ph:arrow-up-right commerce-external" aria-hidden="true" />
                      </a>
                    )
                  })}
                </div>
              </section>
            )
          })}
      <p className="commerce-footnote">
        {mobile ? "从国家站返回可回到当前平台。" : "所有入口在新标签页打开。"}
        部分站点和工具需登录或符合当地访问条件；全球站的国家与配送地区请在原网站内选择。
      </p>
    </main>
  )
}
