import { describe, expect, it } from "vitest"
import { filterTopicEntries, platformSearchLink, readTopics, topicPlatforms, topicSources, validateTopicSettings, writeTopics } from "../shared/topic"
import type { Topic } from "../shared/topic"
import type { FeedEntry } from "../shared/portal"

const topic: Topic = { id: "topic-one", name: "跨境电商", include: ["Temu", "跨境"], exclude: ["培训"], scope: "all", platforms: [], period: "7d", sort: "latest" }
const now = Date.parse("2026-10-21T08:00:00Z")
const entry = (title: string, pubDate?: number): FeedEntry => ({ key: title, sourceId: "baidu", item: { id: title, title, url: `https://example.com/${encodeURIComponent(title)}`, pubDate }, updatedTime: now, cached: false })
describe("个性化主题", () => {
  it("任意名称与词可保存，规范化词但不改原偏好", () => {
    const storage = new Map<string, string>([["jingman-guest-preferences", "原设置"]])
    const adapter = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => {
      storage.set(k, v)
    } }
    writeTopics(adapter, { version: 1, topics: [{ ...topic, include: [" TEMU ", "temu", "跨境"] }], activeId: topic.id })
    expect(readTopics(adapter).topics[0].include).toEqual(["TEMU", "跨境"])
    expect(storage.get("jingman-guest-preferences")).toBe("原设置")
  })
  it.each([{ ...topic, include: [] }, { ...topic, name: " " }, { ...topic, include: ["x".repeat(41)] }, { ...topic, scope: "selected", platforms: [] }, { ...topic, period: "bad" }, { ...topic, extra: "bad" }])("无效设置拒绝，不静默截断", (t) => {
    expect(() => validateTopicSettings({ version: 1, topics: [t] })).toThrow()
  })
  it("重复名称、重复ID和第13个主题拒绝", () => {
    expect(() => validateTopicSettings({ version: 1, topics: [topic, { ...topic, id: "topic-two" }] })).toThrow()
    expect(() => validateTopicSettings({ version: 1, topics: Array.from({ length: 13 }, (_, i) => ({ ...topic, id: `topic-${i}`, name: `主题${i}` })) })).toThrow()
  })
  it("全平台注册表包含全部子来源，不受原栏目24个上限影响", () => {
    expect(topicSources(topic).length).toBeGreaterThan(24)
    expect(new Set(topicPlatforms.map(p => p.name)).size).toBe(topicPlatforms.length)
    expect(topicSources({ ...topic, scope: "selected", platforms: ["bilibili-hot-search"] })).toContain("bilibili-hot-search")
  })
  it("内容任一包含词匹配，排除优先；未知时间分开且旧时间不冒充近期", () => {
    const result = filterTopicEntries([entry("TEMU新政", now - 100), entry("跨境培训", now), entry("跨境旧闻", now - 8 * 86400000), entry("跨境消息"), entry("其他")], topic, now)
    expect(result.known.map(x => x.item.title)).toEqual(["TEMU新政"])
    expect(result.unknown.map(x => x.item.title)).toEqual(["跨境消息"])
  })
  it("站外搜索词正确编码且只返回固定平台地址", () => {
    expect(platformSearchLink("weibo", "跨境 & AI")).toBe(`https://s.weibo.com/weibo?q=${encodeURIComponent("跨境 & AI")}`)
    expect(platformSearchLink("zhihu", "跨境")).toContain("www.zhihu.com/search?")
  })
  it("坏JSON读取为独立空设置，不修改原值；写入失败抛错让界面提示", () => {
    expect(readTopics({ getItem: () => "bad" }).topics).toEqual([])
    expect(() => writeTopics({ setItem: () => {
      throw new Error("quota")
    } }, { version: 1, topics: [topic] })).toThrow("quota")
  })
})
