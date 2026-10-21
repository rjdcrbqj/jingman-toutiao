import { describe, expect, it } from "vitest"
import { loadPodcastItems, parsePodcastItems } from "../server/utils/xiaoyuzhou"
import { sources } from "../shared/sources"
import { validateLayout } from "../shared/portal-layout"

const first = "60502e253c92d4f62c2a9577"
const second = "5e5c52c9418a84a04625e6cc"
const id1 = "6ad2412d0e4e410a05be01a7"
const id2 = "6ad6a22b336a696d21590ba6"
const episode = (id = id1, pid = first, pubDate = "2026-10-18T16:00:00.000Z") => ({ eid: id, pid, title: " AI 新单集 ", pubDate })
const page = (pid: string, title: string, episodes: unknown[]) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { podcast: { pid, title, episodes } } } })}</script>`

describe("小宇宙主题播客更新", () => {
  it("ai和跨境电商来源可分别选择并保存至自定义栏目", () => {
    expect(sources["xiaoyuzhou-ai"].title).toBe("AI播客")
    expect(sources["xiaoyuzhou-crossborder"].title).toBe("跨境电商播客")
    const layout = validateLayout({ version: 1, views: {}, modules: [{ id: "module-podcasts", name: "跨境电商＋AI", sources: ["xiaoyuzhou-ai", "xiaoyuzhou-crossborder"] }] })
    expect(layout.modules[0].sources).toEqual(["xiaoyuzhou-ai", "xiaoyuzhou-crossborder"])
  })
  it("从公开节目页读取单集，保留节目名和真实发布时间，不收集音频或正文", () => {
    const input = { ...episode(), enclosure: { url: "https://example.com/audio.mp3" }, mediaKey: "not-kept", description: "完整长文不收集", shownotes: "全文", transcript: "不收集", url: "javascript:alert(1)" }
    expect(parsePodcastItems(page(first, "十字路口Crossing", [input]), first)).toEqual([
      { id: id1, title: "AI 新单集", url: `https://www.xiaoyuzhoufm.com/episode/${id1}`, pubDate: Date.parse(input.pubDate), extra: { hover: "节目：十字路口Crossing" } },
    ])
  })
  it("跳过空标题、无效ID、混入其他节目的条目，按单集ID去重", () => {
    const html = page(first, "播客", [episode(), episode(), { ...episode(id2), title: " " }, episode("../bad"), episode(id2, second)])
    expect(parsePodcastItems(html, first).map(item => item.id)).toEqual([id1])
  })
  it("按发布时间倒序，不以页面顺序或抓取时间替代", () => {
    const items = parsePodcastItems(page(first, "播客", [episode(), episode(id2, first, "2026-10-20T00:00:00.000Z")]), first)
    expect(items.map(i => i.id)).toEqual([id2, id1])
  })
  it("跳过无效日期，不将旧单集伪装成今日更新", () => {
    const html = page(first, "播客", [episode(id1), episode(id2, first, "invalid"), { ...episode(id2), pubDate: null }])
    expect(parsePodcastItems(html, first)).toHaveLength(1)
  })
  it.each(["<html>请验证</html>", "<script id=\"__NEXT_DATA__\">not json</script>", page(first, "播客", []), page(second, "错误节目", [episode()])])("失效、空列表或不匹配的页面明确失败，不返回假成功", (html) => {
    expect(() => parsePodcastItems(html, first)).toThrow("小宇宙")
  })
  it("合并预先指定的节目更新，使用公开节目URL并按时间排序", async () => {
    const urls: string[] = []
    const items = await loadPodcastItems([first, second], async (url) => {
      urls.push(url)
      return url.endsWith(first) ? page(first, "节目一", [episode()]) : page(second, "节目二", [episode(id2, second, "2026-10-20T00:00:00.000Z")])
    })
    expect(urls).toEqual([`https://www.xiaoyuzhoufm.com/podcast/${first}`, `https://www.xiaoyuzhoufm.com/podcast/${second}`])
    expect(items.map(i => i.id)).toEqual([id2, id1])
  })
  it("任一节目请求失败即失败，交由既有来源缓存机制处理", async () => {
    await expect(loadPodcastItems([first, second], async (url) => {
      if (url.endsWith(second)) throw new Error("upstream unavailable")
      return page(first, "播客", [episode()])
    })).rejects.toThrow("upstream unavailable")
  })
})
