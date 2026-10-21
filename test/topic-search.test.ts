import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { parseAmzSearch, parseBaiduSearch, parseGithubSearch, parseWallstreetSearch } from "../server/search/adapters"
import { createSearchService, createSearchStore, searchCacheKey, validateSearchRequest } from "../server/search/service"
import type { SearchReply } from "../shared/topic-search"

const now = Date.parse("2026-10-21T08:00:00Z")
const html = `<title>百度资讯搜索_跨境</title><div id="content_left"><div tpl="news-normal"><h3><a href="https://example.com/a"><em>跨境</em> 新政</a></h3><span aria-label="发布于：2小时前">2小时前</span><span aria-label="摘要 新闻详情 摘要结束">新闻详情</span><span aria-label="新闻来源：原报社">原报社</span></div></div>`
const request = { platform: "baidu", q: "跨境", period: "7d", sort: "latest" } as const
describe("主题主动搜索", () => {
  it("已验证的微博和贴吧可以主动搜索", () => {
    expect(validateSearchRequest({ ...request, platform: "weibo" }).platform).toBe("weibo")
    expect(validateSearchRequest({ ...request, platform: "tieba" }).platform).toBe("tieba")
  })
  it("aMZ123主动搜索只接收文章原链、纯文本与真实发布时间", () => {
    const rows = [{ title: "<em>跨境电商</em> 新规", target_url: "https://www.amz123.com/t/news1", description: "<p>出口物流变化</p>", extra_data: { published_at: now / 1000, author: { name: "作者" } } }, { title: "坏链接", target_url: "https://evil.com/t/news1" }]
    const items = parseAmzSearch(JSON.stringify({ data: { rows } }), now)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: "跨境电商 新规", url: "https://www.amz123.com/t/news1", pubDate: now })
    expect(items[0].extra?.hover).toContain("出口物流变化")
    expect(parseAmzSearch(JSON.stringify({ data: { rows: [] } }), now)).toEqual([])
    expect(() => parseAmzSearch("{\"message\":\"login required\"}", now)).toThrow()
    expect(() => parseAmzSearch(JSON.stringify({ data: { rows: [rows[1]] } }), now)).toThrow()
  })
  it("华尔街见闻去高亮标签、保留原始日期、只输出文章链接", () => {
    const items = [{ id: 123, title: "跨境<em>电商</em>", uri: "https://wallstreetcn.com/articles/123?keyword=x", content: "公开搜索摘要", display_time: now / 1000 }, { id: 124, title: "未确认日期", uri: "https://wallstreetcn.com/articles/124", display_time: (now + 86400000) / 1000 }]
    const result = parseWallstreetSearch(JSON.stringify({ code: 20000, data: { items } }), now)
    expect(result[0]).toMatchObject({ title: "跨境电商", url: "https://wallstreetcn.com/articles/123", pubDate: now })
    expect(result[1].pubDate).toBeUndefined()
    expect(parseWallstreetSearch("{\"code\":20000,\"data\":{\"items\":[]}}", now)).toEqual([])
    expect(() => parseWallstreetSearch("{\"code\":401,\"data\":{\"items\":[]}}", now)).toThrow()
  })
  it("新站点通过关键词主动请求搜索接口而非热点列表", async () => {
    const calls: { url: string, options: unknown }[] = []
    const search = createSearchService({ secret: "test", now: () => now, getCache: async () => undefined, setCache: async () => {}, takeQuota: async () => true, fetchPage: async (url, options) => {
      calls.push({ url, options })
      return url.includes("amz123") ? "{\"data\":{\"rows\":[]}}" : "{\"code\":20000,\"data\":{\"items\":[]}}"
    } })
    const amz = await search({ ...request, platform: "amz123", q: "自定义&词语" }, "client")
    const wall = await search({ ...request, platform: "wallstreetcn", q: "自定义&词语" }, "client")
    expect(amz.id).toBe("amz123")
    expect(wall.id).toBe("wallstreetcn-news")
    expect(calls[0]).toMatchObject({ url: "https://api.amz123.com/global_search/v1/web/search", options: { method: "POST", body: { type: 1, keyword: "自定义&词语", page: { num: 1, size: 20 } } } })
    expect(new URL(calls[1].url).searchParams.get("query")).toBe("自定义&词语")
    expect(new URL(calls[1].url).pathname).toBe("/apiv1/search/article")
  })
  it("gitHub公共搜索输出项目名/链接/更新时间，不把项目更新当新闻发布", () => {
    const data = { items: [{ full_name: "demo/crossborder", html_url: "https://github.com/demo/crossborder", description: "跨境电商工具", stargazers_count: 8, updated_at: "2026-10-21T07:00:00Z" }, { full_name: "bad/repo", html_url: "javascript:bad" }] }
    const result = parseGithubSearch(JSON.stringify(data))
    expect(result).toHaveLength(1)
    expect(result[0].extra?.info).toContain("项目更新")
    expect(() => parseGithubSearch("{\"message\":\"rate limit\"}")).toThrow()
  })
  it("解析真实资讯结构，去标签，保留原始发布方和相对时间说明", () => {
    const item = parseBaiduSearch(html, now)[0]
    expect(item.title).toBe("跨境 新政")
    expect(item.url).toBe("https://example.com/a")
    expect(item.pubDate).toBe(now - 7200000)
    expect(item.extra?.hover).toContain("原报社")
    expect(item.extra?.info).toContain("约")
  })
  it("日期不明不伪造日期，过滤危险网址与重复原文", () => {
    const input = html.replaceAll("2小时前", "未知") + html.replaceAll("https://example.com/a", "javascript:alert(1)")
    expect(parseBaiduSearch(input, now)).toHaveLength(1)
    expect(parseBaiduSearch(input, now)[0].pubDate).toBeUndefined()
  })
  it.each(["<html>请完成验证</html>", "<title>登录</title>", "<title>百度资讯搜索</title><div id=content_left>格式变化</div>"])("验证页/无效结构不当成空结果", (input) => {
    expect(() => parseBaiduSearch(input, now)).toThrow()
  })
  it("只有明确没有结果才可成功空列表", () => {
    expect(parseBaiduSearch("<title>百度资讯搜索</title><div id=content_left>抱歉，没有找到相关结果</div>", now)).toEqual([])
  })
  it.each([{ ...request, platform: "constructor" }, { ...request, q: "" }, { ...request, q: "x".repeat(41) }, { ...request, url: "http://127.0.0.1" }, { ...request, period: "bad" }])("拒绝任意上游/过长/非法请求", (r) => {
    expect(() => validateSearchRequest(r)).toThrow()
  })
  it("缓存按词/时间/排序隔离，不含原始查询和SQL字符", async () => {
    const a = await searchCacheKey(request)
    expect(a).toMatch(/^topic-search:[a-f\d]{64}$/)
    expect(a).not.toBe(await searchCacheKey({ ...request, q: "AI" }))
    expect(a).not.toBe(await searchCacheKey({ ...request, period: "all" }))
  })
  it("真实SQLite原子限额30次/10分钟，过期可恢复", async () => {
    const db = createDatabase(sqlite({ name: ":memory:" }))
    await db.exec(readFileSync("migrations/0004_topic_search_limits.sql", "utf8"))
    const store = createSearchStore(db)
    for (let i = 0; i < 30; i++) expect(await store.takeQuota("hash", now)).toBe(true)
    expect(await store.takeQuota("hash", now)).toBe(false)
    expect(await store.takeQuota("hash", now + 600001)).toBe(true)
  })
  it("重复查询合并，成功缓存复用不再扣额度，上游失败保留原时间", async () => {
    const directRequest = { ...request, platform: "github" } as const
    let saved: SearchReply | undefined
    let calls = 0
    let quotas = 0
    let clock = now
    let failed = false
    const search = createSearchService({ secret: "test-secret", now: () => clock, getCache: async () => saved, setCache: async (_key, value) => {
      saved = value
    }, takeQuota: async () => {
      quotas++
      return true
    }, fetchPage: async () => {
      calls++
      if (failed) throw new Error("403")
      return "{\"items\":[]}"
    } })
    await Promise.all([search(directRequest, "client"), search(directRequest, "client")])
    expect(calls).toBe(1)
    expect(quotas).toBe(1)
    await search(directRequest, "client")
    expect(calls).toBe(1)
    clock += 1800001
    failed = true
    const fallback = await search(directRequest, "client")
    expect(fallback.status).toBe("cache")
    expect(fallback.updatedTime).toBe(now)
  })
  it("缺少配置、限流和上游失效时明确失败", async () => {
    const directRequest = { ...request, platform: "github" } as const
    const deps = { secret: "test", now: () => now, getCache: async () => undefined, setCache: async () => {}, takeQuota: async () => false, fetchPage: async () => html }
    await expect(createSearchService({ ...deps, secret: "" })(directRequest, "client")).rejects.toMatchObject({ statusCode: 503 })
    await expect(createSearchService(deps)(directRequest, "client")).rejects.toMatchObject({ statusCode: 429 })
    await expect(createSearchService({ ...deps, takeQuota: async () => true, fetchPage: async () => "captcha" })(directRequest, "client")).rejects.toThrow()
  })
})
