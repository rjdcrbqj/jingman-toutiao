import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createGenerator } from "unocss"
import unoConfig from "../uno.config"
import type { NewsItem, SourceID, SourceResponse } from "../shared/types"
import { articleImage, articleSummary, getViewSources, mergeNews, navigation, safeWebUrl } from "../shared/portal"

function response(id: string, items: Partial<NewsItem>[]): SourceResponse {
  return { id: id as SourceID, status: "success", updatedTime: 1700000000000, items: items.map((item, i) => ({ id: i, title: `${id} ${i}`, url: `https://example.com/${id}/${i}`, ...item })) }
}

describe("公共资讯流", () => {
  it("今日热点仅包含跨境来源，平台栏顺序同步决定资讯交错顺序", () => {
    const ids = getViewSources("hottest", [])
    expect(ids).toEqual(["amz123", "dny123", "cifnews", "ikjzd", "marketplacepulse", "xiaoyuzhou-crossborder", "policy"])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).not.toContain("nowcoder")
    expect(ids).not.toContain("wallstreetcn-hot")
    expect(mergeNews(ids.map(id => response(id, [{}]))).map(entry => entry.sourceId)).toEqual(ids)
    expect(getViewSources("focus", ["chongbuluo-hot", "amz123"])).toEqual(["chongbuluo-hot", "amz123"])
    expect(getViewSources("realtime", [])[0]).toBe("cls-telegraph")
  })
  it("交错展示来源，按原文地址去重，并移除非网页链接", () => {
    const result = mergeNews([
      response("nowcoder", [{ title: "甲", url: "https://example.com/one" }, { title: "乙" }]),
      response("chongbuluo-hot", [{ title: "重复", url: "https://example.com/one" }, { title: "丙" }, { url: "javascript:alert(1)" }]),
    ])
    expect(result.map(item => item.item.title)).toEqual(["甲", "乙", "丙"])
    expect(result.every(item => item.updatedTime === 1700000000000)).toBe(true)
    expect(result[0].item.pubDate).toBeUndefined()
  })

  it("支持平台筛选及标题、来源、摘要的搜索", () => {
    const all = [response("nowcoder", [{ title: "城市生活" }]), response("ithome", [{ title: "新产品", extra: { hover: "开源 AI" } }])]
    expect(mergeNews(all, { source: "ithome", query: "ai" })).toHaveLength(1)
    expect(mergeNews(all, { query: "IT之家" })).toHaveLength(1)
    expect(mergeNews(all, { query: "不存在的内容" })).toHaveLength(0)
    expect(mergeNews(all, { source: "chongbuluo-hot" })).toHaveLength(0)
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

  it("shared 数据文件中的图标类名在 UnoCSS 扫描范围内并生成对应 CSS", async () => {
    // 回归：UnoCSS 默认只扫描 .tsx/.jsx/.vue 等文件；shared/ 下的纯 .ts 数据文件
    // 携带图标类名（如 shared/portal.ts 的 i-ph:house-fill），必须显式纳入扫描，
    // 否则图标 CSS 静默缺失（今日热点/众筹灵感图标曾因此消失）。
    const pipeline = unoConfig.content?.pipeline
    const include = pipeline && typeof pipeline === "object" ? pipeline.include : undefined
    const rules = Array.isArray(include) ? include : include ? [include] : []
    const dataFiles = ["shared/portal.ts", "shared/product-research.ts"]
    for (const file of dataFiles) {
      expect(rules.some(rule => typeof rule === "string" ? file.includes(rule) : rule.test(file)), `${file} 不在 UnoCSS 扫描范围内`).toBe(true)
    }
    const uno = await createGenerator(unoConfig)
    for (const file of dataFiles) {
      const source = await readFile(join(process.cwd(), file), "utf8")
      const icons = [...new Set([...source.matchAll(/\bi-[a-z0-9]+:[a-z0-9-]+/g)].map(m => m[0]))]
      expect(icons.length, `${file} 未找到图标类名`).toBeGreaterThan(0)
      const { css } = await uno.generate(source)
      for (const icon of icons) {
        expect(css, `${icon} 未生成 CSS 规则`).toContain(icon.replace(/:/g, "\\:"))
      }
    }
  })

  it("关注列表沿用合法来源并解析旧别名，分类只返回相关来源", () => {
    expect(getViewSources("focus", ["qqvideo", "qqvideo-tv-hotsearch", "removed-source"])).toEqual(["qqvideo-tv-hotsearch"])
    expect(getViewSources("focus", [])).toEqual([])
    expect(getViewSources("tech", [])).toContain("ithome")
    expect(getViewSources("tech", [])).not.toContain("chongbuluo-hot")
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
