import { describe, expect, it } from "vitest"
import { loadPolicyNews, parsePolicyArticle, parsePolicyLibrary } from "../server/utils/policy"

const now = Date.parse("2026-10-26T06:00:00Z")
const row = { title: "关于<em>跨境</em>电子商务出口退运商品税收优惠政策的公告", url: "https://www.gov.cn/zhengce/zhengceku/202602/content_7057580.htm", puborg: "财政部 海关总署 税务总局", pubtimeStr: "2026.02.10", summary: "支持跨境电子商务发展<script>bad()</script>" }
const library = (rows: unknown[]) => ({ code: 200, searchVO: { catMap: { bumenfile: { listVO: rows } } } })
const article = `<meta name="ArticleTitle" content="商务部介绍电子商务发展情况"><meta name="PubDate" content="2026-10-23 10:22"><div class="art-con"><p>消费继续发展。</p><p>跨境电商进出口增长4.4%。</p></div>`

describe("跨境政策汇总", () => {
  it("只取六部门相关政策，清洗高亮和摘要，保留政府网日期及发布机构", () => {
    const items = parsePolicyLibrary(library([row, { ...row, url: "https://evil.example/a" }, { ...row, puborg: "教育部" }, { ...row, title: "羊毛进口配额", summary: "配额分配" }]), now)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: "关于跨境电子商务出口退运商品税收优惠政策的公告", pubDate: Date.parse("2026-02-10T00:00:00+08:00"), extra: { publisher: "财政部 海关总署 税务总局", datePrecision: "day" } })
    expect(items[0].extra?.hover).not.toContain("bad()")
    expect(parsePolicyLibrary(library([{ ...row, pubtimeStr: "2027.02.10" }, { ...row, pubtimeStr: "2026.02.30" }]), now)).toEqual([])
    expect(() => parsePolicyLibrary({ code: 500 }, now)).toThrow()
  })
  it("正文包含跨境电商的商务部新闻也收录，拒绝纯内贸新闻和其他域名", () => {
    const url = "https://www.mofcom.gov.cn/xwfb/sjfzrfb/art/2026/art_abc123.html"
    expect(parsePolicyArticle(article, url, now)).toMatchObject({ title: "商务部介绍电子商务发展情况", extra: { publisher: "商务部", hover: "跨境电商进出口增长4.4%。" }, pubDate: Date.parse("2026-10-23T10:22:00+08:00") })
    expect(parsePolicyArticle(article.replace("跨境电商", "国内零售"), url, now)).toBeUndefined()
    expect(parsePolicyArticle(article, "https://evil.example/a", now)).toBeUndefined()
  })
  it("合并去重并按时间排序，单一路径失败仍保留其他真实来源，全部失败则报错", async () => {
    const fetcher = async (url: string) => {
      if (url.includes("search-gov")) return library([row, row])
      if (url === "https://www.mofcom.gov.cn/") return `<a href="/xwfb/sjfzrfb/art/2026/art_abc123.html">电子商务发展情况</a><a href="https://evil.example/a">跨境电商</a>`
      return article
    }
    const items = await loadPolicyNews(fetcher, now)
    expect(items).toHaveLength(2)
    expect(items[0].extra?.publisher).toBe("商务部")
    expect(items[1].url).toBe(row.url)
    expect(await loadPolicyNews(async (url) => {
      if (url.includes("search-gov")) return library([row])
      throw new Error("连接失败")
    }, now)).toHaveLength(1)
    await expect(loadPolicyNews(async () => {
      throw new Error("连接失败")
    }, now)).rejects.toThrow()
  })
})
