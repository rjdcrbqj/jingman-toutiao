import { describe, expect, it } from "vitest"
import { parseCifnews, parseDny123, parseIkjzd, parseMarketplacePulse, parseMofcom } from "../server/utils/crossborder"
import { mergeNews } from "../shared/portal"
import { topicEntryTime } from "../shared/topic"

const now = Date.parse("2026-10-22T12:00:00Z")
const cif = (href = "/article/189611", date = "2026-10-22 11:26:08.0") => `<div class="cif-article"><a class="cif-article__tit" href="${href}">AI已经杀进大卖内部！</a><div class="cif-article__desc">AI重构跨境电商：<b>产品与增长</b><script>bad()</script></div><div class="cif-article__binfo"><span data-cifnews-time="${date}">46分钟前</span></div></div>`
const ikj = `<li><a class="title" href="/articles/1810625995698824983">美国海关小包监管再加码</a><div class="desc">近日，美国海关发布一项拟议规则</div><div class="info"><span class="time">2026/10/21 18:17:17</span></div></li>`
const mof = `<ul class="policy-list"><li><em>【对外贸易】</em><a href="/zcfb/zc/art/2026/art_531d1a665fab4dafb810927f37788e24.html">商务部 海关总署公告2026年第52号</a><span>2026-10-19</span></li></ul>`
const atom = (extra = "") => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Marketplace Pulse</title><entry><title type="html">Amazon &amp; TikTok</title><link rel="self" href="https://evil.example/a"/><link rel="alternate" href="http://www.marketplacepulse.com/articles/amazon-tiktok"/><published>2026-10-09T16:30:00Z</published><updated>2026-10-10T16:30:00Z</updated><summary type="html">&lt;p&gt;Market research&lt;/p&gt;</summary></entry>${extra}</feed>`

describe("跨境公开来源解析", () => {
  it("dNY123读取最新文章列表，去重并保留UTC时间、原文和纯文本摘要", () => {
    const row = `<div class="ugc-article-detail"><a class="ugc-article-title" href="/t/6rbhpuPk">Shopee &amp; TikTok</a><section class="ugc-article-description"><b>东南亚资讯</b><script>bad()</script></section><div class="ugc-article-bottom"><span class="ugc-title-color">2026-10-22 01:24</span></div></div>`
    const items = parseDny123(`${row}${row}<a href="/t/advert">广告</a>`, now)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: "Shopee & TikTok", url: "https://www.dny123.com/t/6rbhpuPk", pubDate: Date.parse("2026-10-22T01:24:00Z"), extra: { hover: "东南亚资讯" } })
    expect(() => parseDny123(row.replace("/t/6rbhpuPk", "https://evil.example/t/abc"), now)).toThrow()
    expect(parseDny123(row.replace("2026-10-22 01:24", "2026-02-30 01:24"), now)[0].pubDate).toBeUndefined()
    expect(parseDny123(row.replace("2026-10-22 01:24", "2027-10-22 01:24"), now)[0].pubDate).toBeUndefined()
    expect(() => parseDny123("<html>请登录</html>", now)).toThrow()
  })
  it("雨果使用公开列表真实时间，摘要纯文本，不使用相对时间重新估算", () => {
    const item = parseCifnews(cif(), now)[0]
    expect(item).toMatchObject({ title: "AI已经杀进大卖内部！", url: "https://www.cifnews.com/article/189611", pubDate: Date.parse("2026-10-22T11:26:08+08:00") })
    expect(item.extra?.hover).toBe("AI重构跨境电商：产品与增长")
  })
  it("跨境知道只读取文章，精确保留大数字文章ID、上海时区、摘要并去重", () => {
    const items = parseIkjzd(`<ul>${ikj}${ikj}<li><a href="/users/index/1">作者</a></li></ul>`, now)
    expect(items).toHaveLength(1)
    expect(items[0].url).toBe("https://www.ikjzd.com/articles/1810625995698824983")
    expect(items[0].pubDate).toBe(Date.parse("2026-10-21T18:17:17+08:00"))
  })
  it("官方Atom保留英文标题、选原文链接、优先发布日期并清洗摘要", () => {
    expect(parseMarketplacePulse(atom(), now)[0]).toMatchObject({ title: "Amazon & TikTok", url: "https://www.marketplacepulse.com/articles/amazon-tiktok", pubDate: Date.parse("2026-10-09T16:30:00Z"), extra: { hover: "Market research", info: "英文原文" } })
  })
  it("atom只有更新时间时明确标注，不把更新时间当发布日期", () => {
    const item = parseMarketplacePulse(atom().replace(/<published>.*?<\/published>/, ""), now)[0]
    expect(item.pubDate).toBe(Date.parse("2026-10-10T16:30:00Z"))
    expect(item.extra?.info).toContain("原站更新")
  })
  it("订阅时间在显示层仍区分原站更新和日期精度，不虚构00:00发布时间", () => {
    const updated = mergeNews([{ id: "marketplacepulse", status: "success", updatedTime: now, items: parseMarketplacePulse(atom().replace(/<published>.*?<\/published>/, ""), now) }])[0]
    expect(topicEntryTime(updated, false)).toContain("更新")
    expect(topicEntryTime(updated, false)).not.toContain("发布")
    const policy = mergeNews([{ id: "mofcom", status: "success", updatedTime: now, items: parseMofcom(mof, now) }])[0]
    expect(topicEntryTime(policy, false)).toContain("2026/10/19")
    expect(topicEntryTime(policy, false)).not.toContain("00:00")
  })
  it("商务部只取政策列表，保留官方域名、政策分类和原始日期粒度", () => {
    const items = parseMofcom(`${mof}<a href="https://elsewhere.example/">外链</a>`, now)
    expect(items).toHaveLength(1)
    expect(items[0].pubDate).toBe(Date.parse("2026-10-19T00:00:00+08:00"))
    expect(items[0].extra?.hover).toBe("【对外贸易】")
    expect(items[0].extra?.info).toContain("原文仅标日期")
  })
  it.each(["javascript:alert(1)", "https://www.cifnews.com.evil.example/article/1", "https://evil.example/article/1", "https://user@www.cifnews.com/article/1", "https://www.cifnews.com/login"])("拒绝危险、伪造域名及非文章链接 %s", (url) => {
    expect(() => parseCifnews(cif(url), now)).toThrow()
  })
  it.each(["未知", "2027-01-01 10:00:00", "2026-02-30 10:00:00"])("缺失/未来/非法日期保留未知，不伪造抓取时间 %s", (date) => {
    expect(parseCifnews(cif("/article/189611", date), now)[0].pubDate).toBeUndefined()
  })
  it("跨来源去重后按原日期排列，最多30条，不让首页推荐旧内容挤占最新内容", () => {
    const rows = Array.from({ length: 40 }, (_, i) => cif(`/article/${i}`, `2026-10-22 10:${String(i).padStart(2, "0")}:00`)).join("")
    const items = parseCifnews(rows + rows, now)
    expect(items).toHaveLength(30)
    expect(items[0].url).toMatch(/\/39$/)
  })
  it.each([parseCifnews, parseIkjzd, parseMofcom, parseMarketplacePulse])("校验页、空结构不能冒充成功空结果", (parse) => {
    expect(() => parse("<html>请登录或完成验证</html>", now)).toThrow()
  })
  it("拒绝XML实体定义、损坏XML和非本站订阅条目", () => {
    expect(() => parseMarketplacePulse(`<!DOCTYPE feed [<!ENTITY leak SYSTEM "file:///secret">]>${atom()}`, now)).toThrow()
    expect(() => parseMarketplacePulse("<feed><entry></feed>", now)).toThrow()
    expect(() => parseMarketplacePulse(atom().replace("http://www.marketplacepulse.com/articles/amazon-tiktok", "https://evil.example/articles/x"), now)).toThrow()
  })
})
