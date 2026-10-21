import { describe, expect, it } from "vitest"
import { createRSSHubSearch, parseRSSHubSearch, rsshubSearchURL } from "../server/search/rsshub"
import { createSearchService } from "../server/search/service"
import { platformSearchLink } from "../shared/topic"

const now = Date.parse("2026-10-21T11:00:00Z")
const feed = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>搜索</title>${items}</channel></rss>`
const item = (title = "跨境电商", link = "https://weibo.com/123/Rabcd", date = "Wed, 21 Oct 2026 10:00:00 GMT") => `<item><title><![CDATA[${title}]]></title><link>${link.replaceAll("&", "&amp;")}</link><description><![CDATA[<p>出口物流<script>bad()</script>资讯</p>]]></description>${date ? `<pubDate>${date}</pubDate>` : ""}</item>`

describe("rSSHub主题搜索", () => {
  it("贴吧失败可打开站外搜索，百度站外入口对应网页搜索", () => {
    const tieba = new URL(platformSearchLink("tieba", "跨境&电商")!)
    expect(tieba.origin).toBe("https://tieba.baidu.com")
    expect(tieba.pathname).toBe("/f/search/res")
    expect(tieba.searchParams.get("qw")).toBe("跨境&电商")
    const baidu = new URL(platformSearchLink("baidu", "跨境电商")!)
    expect(baidu.searchParams.get("wd")).toBe("跨境电商")
    expect(baidu.searchParams.has("tn")).toBe(false)
  })
  it("固定自建实例与白名单路由，任意关键词不能改路径，签名不包含原始密钥", () => {
    const url = new URL(rsshubSearchURL("weibo", "跨境/电商?x=1&y=2", "test-secret"))
    expect(url.origin).toBe("https://jingman-rsshub-test.zhangxiao-studio-2026.workers.dev")
    expect(url.pathname).toBe(`/weibo/keyword/${encodeURIComponent("跨境/电商?x=1&y=2")}`)
    expect(url.searchParams.get("code")).toMatch(/^[a-f\d]{32}$/)
    expect(url.href).not.toContain("test-secret")
    expect(() => rsshubSearchURL("github" as any, "x", "test")).toThrow()
    expect(() => rsshubSearchURL("weibo", "..", "test")).toThrow()
  })
  it("保留真实时间、纯文本与原文链接，去重并标注来源", () => {
    const rows = parseRSSHubSearch(feed(item("<b>跨境电商</b>") + item()), "weibo", now)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ title: "跨境电商", url: "https://weibo.com/123/Rabcd", pubDate: now - 3600000 })
    expect(rows[0].extra?.info).toContain("RSSHub")
    expect(rows[0].extra?.hover).not.toContain("bad()")
  })
  it("日期不明或未来日期不伪造为本次获取时间", () => {
    const rows = parseRSSHubSearch(feed(item("跨境电商", "https://tieba.baidu.com/p/123", "") + item("AI", "https://tieba.baidu.com/p/124", "Wed, 21 Oct 2099 10:00:00 GMT")), "tieba", now)
    expect(rows).toHaveLength(2)
    expect(rows.every(r => r.pubDate === undefined)).toBe(true)
  })
  it("百度为网页搜索，过滤推广链接；缺少日期保持未知", () => {
    const rows = parseRSSHubSearch(feed(item("跨境电商百科", "http://www.baidu.com/link?url=abc", "") + item("推广", "https://www.baidu.com/baidu.php?url=ad", "")), "baidu", now)
    expect(rows).toHaveLength(1)
    expect(rows[0].pubDate).toBeUndefined()
    expect(rows[0].extra?.info).toContain("网页搜索")
    expect(parseRSSHubSearch(feed(item("推广", "https://www.baidu.com/baidu.php?url=ad", "")), "baidu", now)).toEqual([])
  })
  it("只允许对应平台原文；危险地址或失效结构不能伪装为空结果", () => {
    for (const input of [feed(item("假内容", "javascript:alert(1)")), feed(item("来源错误", "https://evil.example/p/1")), "<html>请登录</html>", "<rss><channel>", "<!DOCTYPE rss [<!ENTITY a \"expand\">]><rss><channel /></rss>"]) {
      expect(() => parseRSSHubSearch(input, "weibo", now)).toThrow()
    }
    expect(parseRSSHubSearch(feed(""), "weibo", now)).toEqual([])
  })
  it("未配置密钥不请求上游；上游错误不泄漏签名或密钥", async () => {
    let calls = 0
    const fetchText = async () => {
      calls++
      throw new Error("URL含code=secret-signature和test-secret")
    }
    await expect(createRSSHubSearch({ key: "", now: () => now, fetchText })("weibo", "跨境")).rejects.toMatchObject({ statusCode: 503 })
    expect(calls).toBe(0)
    const error = await createRSSHubSearch({ key: "test-secret", now: () => now, fetchText })("weibo", "跨境").catch(e => e)
    expect(error.message).not.toMatch(/secret-signature|test-secret|code=/)
  })
  it("自建实例返回的RSS经过真实解析后输出，不返回密钥或请求地址", async () => {
    const search = createRSSHubSearch({ key: "test-secret", now: () => now, fetchText: async (url) => {
      expect(new URL(url).pathname).toContain("/weibo/keyword/")
      return feed(item())
    } })
    const rows = await search("weibo", "跨境电商")
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toMatch(/test-secret|workers\.dev|code=/)
  })
  it("复用主题缓存与额度，上游失败可使用原时间的旧缓存", async () => {
    let cached: any
    let calls = 0
    let quota = 0
    let clock = now
    const search = createSearchService({ secret: "test", now: () => clock, getCache: async () => cached, setCache: async (_key, value) => {
      cached = value
    }, takeQuota: async () => {
      quota++
      return true
    }, fetchPage: async () => {
      throw new Error("不能使用旧百度资讯接口")
    }, fetchRSSHub: async () => {
      calls++
      if (calls > 1) throw new Error("upstream failed")
      return parseRSSHubSearch(feed(item()), "weibo", now)
    } })
    const request = { platform: "weibo", q: "跨境电商", period: "7d", sort: "latest" }
    const replies = await Promise.all([search(request, "client"), search(request, "client")])
    expect(replies[0].id).toBe("weibo")
    expect(calls).toBe(1)
    expect(quota).toBe(1)
    await search(request, "client")
    expect(calls).toBe(1)
    clock += 1800001
    expect(await search(request, "client")).toMatchObject({ status: "cache", updatedTime: now })
  })
})
