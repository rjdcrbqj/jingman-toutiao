import { describe, expect, it } from "vitest"
import { parseAmz123Items } from "../server/utils/amz123"
import { getViewSources, quickSources } from "../shared/portal"

describe("aMZ123 跨境快讯", () => {
  it("读取公开快讯标题和原文链接，使用页面提供的准确发布时间", () => {
    const html = `<main>
      <a class="kx-item-title" href="/kx/AwePEY1B"><div>俄罗斯二手车市场9月同比增长0.7%，年内首度转正</div></a>
      <a class="kx-item-title" href="https://www.amz123.com/kx/TCfNPSDS">Etsy &amp; 节日营销</a>
      <a class="kx-item-title" href="/kx/AwePEY1B">重复</a>
      <a class="kx-item-title" href="https://example.com/kx/ad">站外广告</a>
      <a class="zb-item" href="/kx/old">早报推荐</a>
    </main><script id="__NUXT_DATA__" type="application/json">${JSON.stringify([
      { id: 1, title: 2, published_at: 3 },
      "AwePEY1B",
      "俄罗斯二手车市场9月同比增长0.7%，年内首度转正",
      1792471788,
      { id: 5, title: 6, published_at: 7 },
      "TCfNPSDS",
      "Etsy & 节日营销",
      1792471180,
    ])}</script>`
    expect(parseAmz123Items(html)).toEqual([
      { id: "AwePEY1B", title: "俄罗斯二手车市场9月同比增长0.7%，年内首度转正", url: "https://www.amz123.com/kx/AwePEY1B", pubDate: 1792471788000 },
      { id: "TCfNPSDS", title: "Etsy & 节日营销", url: "https://www.amz123.com/kx/TCfNPSDS", pubDate: 1792471180000 },
    ])
  })

  it("无准确时间时保留标题，不将抓取时间当作发布时间", () => {
    const result = parseAmz123Items("<main><a class=\"kx-item-title\" href=\"/kx/abc\">平台新消息</a></main><script id=\"__NUXT_DATA__\">invalid</script>")
    expect(result).toEqual([{ id: "abc", title: "平台新消息", url: "https://www.amz123.com/kx/abc" }])
  })

  it("上游页面变更或返回验证页面时明确报错", () => {
    expect(() => parseAmz123Items("<html>请进行验证</html>")).toThrow("AMZ123")
  })

  it("首页和实时快讯包含 AMZ123 独立来源", () => {
    expect(getViewSources("hottest", [])).toContain("amz123")
    expect(getViewSources("realtime", [])).toContain("amz123")
    expect(quickSources).toContain("amz123")
  })
})
