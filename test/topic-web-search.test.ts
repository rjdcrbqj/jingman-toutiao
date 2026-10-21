import { readFileSync } from "node:fs"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { describe, expect, it } from "vitest"
import { validateWebSearch, webReplyLabel, webResultSource, webSearchDomains, webSearchPayload } from "../shared/topic-web-search"
import { createWebSearchService, createWebSearchStore, dailySearchLimit, parseWebSearch } from "../server/search/web-search"

const now = Date.parse("2026-10-21T09:00:00Z")
const input = { q: "跨境电商", period: "7d", sort: "latest", platforms: ["zhihu", "bilibili-hot-search"] }
const fixture = { code: 200, data: { webPages: { value: [
  { name: "<em>跨境电商</em> 视频", url: "https://www.bilibili.com/video/BV123", snippet: "公开摘要", datePublished: "2026-10-20T12:00:00+08:00" },
  { name: "跨境问答", url: "https://www.zhihu.com/question/123", snippet: "相关讨论" },
  { name: "恶意冒充", url: "https://www.zhihu.com.evil.example/question/1" },
] } } }
const deps = () => ({ key: "test-key", secret: "test-secret", dailyLimit: 100, now: () => now, getCache: async () => undefined, setCache: async () => {}, takeQuota: async () => true, fetchSearch: async () => JSON.stringify(fixture) })

describe("跨站网页搜索", () => {
  it("百度和贴吧同时选择时优先最具体域名，保持贴吧来源", () => {
    expect(webResultSource(new URL("https://tieba.baidu.com/p/123"), ["baidu", "tieba"])).toBe("tieba")
  })
  it("空缓存失败回退的状态和原时间传到前端，不冒充搜索成功", () => {
    const reply = { provider: "bocha", status: "cache", responses: [], updatedTime: now, notice: "跨站搜索暂不可用，显示此前索引缓存" }
    const batch = webSearchPayload(reply)
    expect(batch.web).toMatchObject({ status: "cache", updatedTime: now, notice: reply.notice })
    expect(webReplyLabel(batch.web!)).toContain("暂不可用")
    expect(webReplyLabel(batch.web!)).toContain("缓存获取于")
    expect(webReplyLabel(batch.web!)).not.toContain("已自动搜索")
  })
  it("按已注册平台生成域名，不允许任意网址和未知平台", () => {
    const req = validateWebSearch(input)
    expect(webSearchDomains(req.platforms)).toContain("bilibili.com")
    expect(webSearchDomains(req.platforms)).toContain("zhihu.com")
    expect(() => validateWebSearch({ ...input, platforms: ["http://127.0.0.1"] })).toThrow()
    expect(() => validateWebSearch({ ...input, endpoint: "http://127.0.0.1" })).toThrow()
    expect(() => validateWebSearch({ ...input, platforms: [] })).toThrow()
    expect(() => validateWebSearch({ ...input, q: "" })).toThrow()
  })
  it("按实际域名分配来源，去HTML并保留日期，忽略范围外或伪造网站", () => {
    const rows = parseWebSearch(JSON.stringify(fixture), validateWebSearch(input), now)
    expect(rows).toHaveLength(2)
    expect(rows.find(r => r.id === "bilibili-hot-search")?.items[0]).toMatchObject({ title: "跨境电商 视频", url: "https://www.bilibili.com/video/BV123", pubDate: Date.parse("2026-10-20T12:00:00+08:00") })
    expect(rows.find(r => r.id === "zhihu")?.items).toHaveLength(1)
    expect(rows.find(r => r.id === "zhihu")?.items[0].pubDate).toBeUndefined()
    expect(rows.flatMap(r => r.items).every(i => typeof i.extra?.info === "string" && i.extra.info.includes("博查索引"))).toBe(true)
  })
  it("真实空数组可为空；无结构、鉴权错误和无效行不冒充空结果", () => {
    expect(parseWebSearch("{\"code\":200,\"data\":{\"webPages\":{\"value\":[]}}}", validateWebSearch(input), now)).toEqual([])
    expect(() => parseWebSearch("{\"code\":401,\"message\":\"test-key\"}", validateWebSearch(input), now)).toThrow()
    expect(() => parseWebSearch("{}", validateWebSearch(input), now)).toThrow()
    expect(() => parseWebSearch(JSON.stringify({ code: 200, data: { webPages: { value: [null, { name: "bad", url: "javascript:alert(1)" }] } } }), validateWebSearch(input), now)).toThrow()
  })
  it("缺密钥或关闭额度时不调用第三方、不扣次数", async () => {
    let called = 0
    const base = { ...deps(), fetchSearch: async () => {
      called++
      return ""
    }, takeQuota: async () => {
      called++
      return true
    } }
    await expect(createWebSearchService({ ...base, key: "" })(input, "client")).rejects.toMatchObject({ statusCode: 503 })
    await expect(createWebSearchService({ ...base, dailyLimit: 0 })(input, "client")).rejects.toMatchObject({ statusCode: 503 })
    expect(called).toBe(0)
    expect(dailySearchLimit(undefined)).toBe(100)
    expect(dailySearchLimit("-1")).toBe(0)
    expect(dailySearchLimit("nonsense")).toBe(0)
  })
  it("一词一次跨站查询，include和时间正确，不传个人Cookie", async () => {
    let calls = 0
    const search = createWebSearchService({ ...deps(), fetchSearch: async (body) => {
      calls++
      expect(body).toMatchObject({ query: "跨境电商", freshness: "oneWeek", count: 50, summary: true })
      expect(body.include.split("|").sort()).toEqual(["bilibili.com", "zhihu.com"])
      expect(body).not.toHaveProperty("cookie")
      return JSON.stringify(fixture)
    } })
    const reply = await search(input, "client")
    expect(calls).toBe(1)
    expect(reply.responses).toHaveLength(2)
  })
  it("原子限额支持全站每日计数且过期恢复", async () => {
    const db = createDatabase(sqlite({ name: ":memory:" }))
    await db.exec(readFileSync("migrations/0004_topic_search_limits.sql", "utf8"))
    const store = createWebSearchStore(db)
    const results = await Promise.all(Array.from({ length: 8 }, () => store.takeQuota("daily", now, 3, now + 86400000)))
    expect(results.filter(Boolean)).toHaveLength(3)
    expect(await store.takeQuota("daily", now + 86400001, 3, now + 172800000)).toBe(true)
  })
  it("不同实例和客户端共同受全站每日上限约束，次日恢复", async () => {
    const db = createDatabase(sqlite({ name: ":memory:" }))
    await db.exec("CREATE TABLE cache (id TEXT PRIMARY KEY, data TEXT, updated INTEGER)")
    await db.exec(readFileSync("migrations/0004_topic_search_limits.sql", "utf8"))
    let calls = 0
    let clock = now
    const base = { ...deps(), ...createWebSearchStore(db), dailyLimit: 2, now: () => clock, fetchSearch: async () => {
      calls++
      return JSON.stringify(fixture)
    } }
    const a = createWebSearchService(base)
    const b = createWebSearchService(base)
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => (i % 2 ? a : b)({ ...input, q: `word${i}` }, `client${i}`)))
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(2)
    expect(calls).toBe(2)
    clock += 86400001
    await a({ ...input, q: "next-day" }, "another-client")
    expect(calls).toBe(3)
  })
  it("命中缓存不计费，范围隔离，失败返回原时间缓存", async () => {
    const db = createDatabase(sqlite({ name: ":memory:" }))
    await db.exec("CREATE TABLE cache (id TEXT PRIMARY KEY, data TEXT, updated INTEGER)")
    await db.exec(readFileSync("migrations/0004_topic_search_limits.sql", "utf8"))
    let clock = now
    let calls = 0
    let failed = false
    const search = createWebSearchService({ ...deps(), ...createWebSearchStore(db), now: () => clock, fetchSearch: async () => {
      calls++
      if (failed) throw new Error("test-key must not leak")
      return JSON.stringify(fixture)
    } })
    await Promise.all([search(input, "client"), search(input, "client")])
    expect(calls).toBe(1)
    await search(input, "client")
    expect(calls).toBe(1)
    clock += 1800001
    failed = true
    const reply = await search(input, "client")
    expect(reply.status).toBe("cache")
    expect(reply.updatedTime).toBe(now)
  })
  it("超额度和第三方异常明确失败，不泄露密钥或上游错误文本", async () => {
    await expect(createWebSearchService({ ...deps(), takeQuota: async () => false })(input, "client")).rejects.toMatchObject({ statusCode: 429 })
    const error = await createWebSearchService({ ...deps(), fetchSearch: async () => {
      throw new Error("test-key")
    } })(input, "client").catch(e => e)
    expect(error.statusCode).toBe(502)
    expect(error.message).not.toContain("test-key")
  })
  it("第三方额度不足给出可处理原因，同时不暴露上游错误细节", async () => {
    const error = await createWebSearchService({ ...deps(), fetchSearch: async () => {
      throw Object.assign(new Error("test-key"), { response: { status: 403 }, data: { message: "账户余额不足 test-key" } })
    } })(input, "client").catch(e => e)
    expect(error.statusCode).toBe(503)
    expect(error.data.reason).toBe("provider_quota")
    expect(error.message).not.toContain("test-key")
  })
})
