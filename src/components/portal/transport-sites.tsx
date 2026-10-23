import { useState } from "react"
import { transportCoverage } from "@shared/transport-coverage"
import { logisticsDirectoryEntries } from "@shared/transport-logistics"
import { defaultTransportFilters, filterTransportSites, parseTransportFilters, transportCountryOptions, transportFilterKey, transportSites } from "@shared/transport-sites"
import type { TransportFilters } from "@shared/transport-sites"

export function TransportDirectory({ query, clearSearch }: { query: string, clearSearch: () => void }) {
  const [filters, setFilters] = useState<TransportFilters>(() => {
    try {
      return parseTransportFilters(localStorage.getItem(transportFilterKey))
    } catch {
      return { ...defaultTransportFilters, countries: [] }
    }
  })
  const [storageFailed, setStorageFailed] = useState(false)
  const updateFilters = (next: TransportFilters) => {
    setFilters(next)
    try {
      localStorage.setItem(transportFilterKey, JSON.stringify(next))
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }
  const reset = () => {
    updateFilters({ ...defaultTransportFilters, countries: [] })
    clearSearch()
  }
  const sites = filterTransportSites(query, filters)
  return (
    <main className="commerce-directory transport-directory" id="news-content" tabIndex={-1}>
      <div className="commerce-intro portal-panel">
        <div>
          <p className="commerce-eyebrow">连接跨境物流与海外仓服务</p>
          <h2>跨境运输与海外仓导航</h2>
          <p>
            已覆盖 AMZ123 找物流目录全部
            {" "}
            {logisticsDirectoryEntries.length}
            {" "}
            条记录，与原有海外仓合并去重。更新于 2026-10-23。
          </p>
        </div>
        <div className="commerce-intro-count">
          <strong>{transportSites.length}</strong>
          <span>家服务企业</span>
        </div>
      </div>
      <section className="transport-filters portal-panel" aria-label="国家与地区筛选">
        <div className="transport-filter-top">
          <h3>按国家 / 地区筛选</h3>
          <button type="button" className="transport-reset" onClick={reset}>清除筛选与搜索</button>
        </div>
        <div className="transport-filter-row">
          <fieldset>
            <legend>筛选范围</legend>
            <label>
              <input type="radio" name="transport-scope" checked={filters.scope === "destinations"} onChange={() => updateFilters({ ...filters, scope: "destinations" })} />
              运输 / 派送目的地
            </label>
            <label>
              <input type="radio" name="transport-scope" checked={filters.scope === "warehouses"} onChange={() => updateFilters({ ...filters, scope: "warehouses" })} />
              海外仓所在地
            </label>
          </fieldset>
          <fieldset>
            <legend>多选匹配</legend>
            <label>
              <input type="radio" name="transport-match" checked={filters.match === "any"} onChange={() => updateFilters({ ...filters, match: "any" })} />
              满足任意一项
            </label>
            <label>
              <input type="radio" name="transport-match" checked={filters.match === "all"} onChange={() => updateFilters({ ...filters, match: "all" })} />
              同时满足全部
            </label>
          </fieldset>
        </div>
        <div className="transport-country-options" role="group" aria-label="多选国家或地区">
          <button type="button" aria-pressed={filters.countries.length === 0} onClick={() => updateFilters({ ...filters, countries: [] })}>不限国家</button>
          {transportCountryOptions.map(country => (
            <button key={country} type="button" aria-pressed={filters.countries.includes(country)} onClick={() => updateFilters({ ...filters, countries: filters.countries.includes(country) ? filters.countries.filter(item => item !== country) : [...filters.countries, country] })}>{country}</button>
          ))}
        </div>
        <p className="transport-filter-hint">
          {filters.countries.length ? `已选 ${filters.countries.length} 项` : "当前不限国家"}
          {" "}
          ·
          {" "}
          {storageFailed ? "浏览器未允许保存，筛选仅本次有效" : "筛选设置保存在当前浏览器"}
          。地区按资料原文保留，不自动展开为所属国家；仓库位置不代表运输范围。
        </p>
      </section>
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
              <button type="button" className="primary-button" onClick={reset}>查看全部跨境运输</button>
            </div>
          )
        : (
            <section className="commerce-section portal-panel" aria-label="跨境运输列表">
              <div className="research-link-grid transport-grid">
                {sites.map(site => (
                  <article key={site.id} className="transport-card">
                    <a className="research-link transport-link" href={site.url} target="_blank" rel="noopener noreferrer" title={new URL(site.url).hostname} aria-label={`${site.label}（新标签页打开）`}>
                      <span className="transport-logo">
                        <img
                          src={transportCoverage[site.id].logo}
                          alt={`${site.label}标志`}
                          width={64}
                          height={64}
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.style.display = "none"
                            event.currentTarget.parentElement?.classList.add("transport-logo-missing")
                          }}
                        />
                      </span>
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
                    <div className="transport-coverage">
                      <p>
                        <span>运输 / 派送</span>
                        <strong>{transportCoverage[site.id].destinations.join("、") || "待确认"}</strong>
                      </p>
                      <p>
                        <span>海外仓</span>
                        <strong>{transportCoverage[site.id].warehouses.join("、") || "待确认"}</strong>
                      </p>
                      <details>
                        <summary>查看范围依据</summary>
                        <p>{transportCoverage[site.id].note}</p>
                        <a href={transportCoverage[site.id].source} target="_blank" rel="noopener noreferrer">企业资料页 ↗</a>
                        {transportCoverage[site.id].logisticsSource && <a href={transportCoverage[site.id].logisticsSource} target="_blank" rel="noopener noreferrer">物流资料页 ↗</a>}
                        {transportCoverage[site.id].destinationSource && <a href={transportCoverage[site.id].destinationSource} target="_blank" rel="noopener noreferrer">物流地区标签来源 ↗</a>}
                        <small>
                          整理于
                          {transportCoverage[site.id].checkedAt}
                          {" "}
                          · 按资料披露
                        </small>
                      </details>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
      <p className="commerce-footnote">企业标志来自公开企业资料页；补充的运输地区按 AMZ123 找物流目录的地区标签收录，仓库地点另据企业介绍整理。运输包含跨境运输及当地派送；未列明范围标为“待确认”。资料披露不代表实时可承运，具体路线、货型及报价请向企业确认。部分入口为企业资料页，已在卡片中标明。</p>
    </main>
  )
}
