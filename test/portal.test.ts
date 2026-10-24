import { describe, expect, it } from "vitest"
import type { NewsItem, SourceID, SourceResponse } from "../shared/types"
import { articleImage, articleSummary, getViewSources, mergeNews, navigation, safeWebUrl } from "../shared/portal"

function response(id: string, items: Partial<NewsItem>[]): SourceResponse {
  return { id: id as SourceID, status: "success", updatedTime: 1700000000000, items: items.map((item, i) => ({ id: i, title: `${id} ${i}`, url: `https://example.com/${id}/${i}`, ...item })) }
}

describe("公共资讯流", () => {
  it("今日热点优先跨境和AI来源，平台栏顺序同步决定资讯交错顺序", () => {
    const ids = getViewSources("hottest", [])
    expect(ids.slice(0, 8)).toEqual(["amz123", "cifnews", "ikjzd", "marketplacepulse", "mofcom", "xiaoyuzhou-crossborder", "aihot", "xiaoyuzhou-ai"])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain("baidu")
    expect(ids).toContain("wallstreetcn-hot")
    expect(mergeNews(ids.map(id => response(id, [{}]))).map(entry => entry.sourceId)).toEqual(ids)
    expect(getViewSources("focus", ["weibo", "amz123"])).toEqual(["weibo", "amz123"])
    expect(getViewSources("realtime", [])[0]).toBe("cls-telegraph")
  })
  it("交错展示来源，按原文地址去重，并移除非网页链接", () => {
    const result = mergeNews([
      response("baidu", [{ title: "甲", url: "https://example.com/one" }, { title: "乙" }]),
      response("weibo", [{ title: "重复", url: "https://example.com/one" }, { title: "丙" }, { url: "javascript:alert(1)" }]),
    ])
    expect(result.map(item => item.item.title)).toEqual(["甲", "乙", "丙"])
    expect(result.every(item => item.updatedTime === 1700000000000)).toBe(true)
    expect(result[0].item.pubDate).toBeUndefined()
  })

  it("支持平台筛选及标题、来源、摘要的搜索", () => {
    const all = [response("baidu", [{ title: "城市生活" }]), response("ithome", [{ title: "新产品", extra: { hover: "开源 AI" } }])]
    expect(mergeNews(all, { source: "ithome", query: "ai" })).toHaveLength(1)
    expect(mergeNews(all, { query: "IT之家" })).toHaveLength(1)
    expect(mergeNews(all, { query: "不存在的内容" })).toHaveLength(0)
    expect(mergeNews(all, { source: "weibo" })).toHaveLength(0)
  })

  it("实时视图按真实发布时间排序，无时间的条目仍保留", () => {
    const result = mergeNews([response("ithome", [{ pubDate: 1700000000000 }, { pubDate: 1700000300000 }, {}])], { sortByTime: true })
    expect(result.map(item => item.item.id)).toEqual([1, 0, 2])
  })

  it("兼容来源放在 extra.date 的真实时间，快讯按发布时间而非抓取时间排列", () => {
    const result = mergeNews([
      response("ithome", [{ id: "older", pubDate: 1700000000000 }]),
      response("wallstreetcn-quick", [{ id: "newer", extra: { date: 1700000300000 } }]),
    ], { sortByTime: true })
    expect(result.map(entry => entry.item.id)).toEqual(["newer", "older"])
    expect(result[0].item.pubDate).toBe(1700000300000)
  })

  it("侧边栏仅保留今日热点与我的关注，去除实时快讯等固定栏目", () => {
    expect(navigation.map(item => item.id)).toEqual(["hottest", "focus"])
    expect(navigation.map(item => item.label)).toEqual(["今日热点", "我的关注"])
  })

  it("关注列表沿用合法来源并解析旧别名，分类只返回相关来源", () => {
    expect(getViewSources("focus", ["bilibili", "bilibili-hot-search", "removed-source"])).toEqual(["bilibili-hot-search"])
    expect(getViewSources("focus", [])).toEqual([])
    expect(getViewSources("tech", [])).toContain("ithome")
    expect(getViewSources("tech", [])).not.toContain("weibo")
  })

  it("只展示已有摘要与安全图片，缺少内容时不补造", () => {
    const item: NewsItem = { id: 1, title: "标题", url: "https://example.com" }
    expect(articleSummary(item)).toBe("")
    expect(articleImage(item)).toBeUndefined()
    expect(articleSummary({ ...item, extra: { hover: "<p>真实摘要</p>\n 第二行" } })).toBe("真实摘要 第二行")
    expect(articleImage({ ...item, extra: { icon: { url: "https://example.com/photo.jpg", scale: 1 } } })).toBe("https://example.com/photo.jpg")
    expect(articleImage({ ...item, extra: { icon: "javascript:alert(1)" } })).toBeUndefined()
    expect(safeWebUrl("data:text/html,hello")).toBeUndefined()
    expect(safeWebUrl("https://example.com/path")).toBe("https://example.com/path")
  })
})
