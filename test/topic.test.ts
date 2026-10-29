import { describe, expect, it } from "vitest"
import { filterTopicEntries, mergeTopicEntries, platformSearchLink, readTopics, searchProgressLabel, topicEntryTime, topicPlatforms, topicPlatformsWithContent, topicSources, validateTopicSettings, writeTopics } from "../shared/topic"
import type { Topic } from "../shared/topic"
import type { FeedEntry } from "../shared/portal"
import type { SourceResponse } from "../shared/types"

const topic: Topic = { id: "topic-one", name: "跨境电商", include: ["Temu", "跨境"], exclude: ["培训"], scope: "all", platforms: [], period: "7d", sort: "latest" }
const now = Date.parse("2026-10-21T08:00:00Z")
const entry = (title: string, pubDate?: number): FeedEntry => ({ key: title, sourceId: "nowcoder", item: { id: title, title, url: `https://example.com/${encodeURIComponent(title)}`, pubDate }, updatedTime: now, cached: false })
describe("个性化主题", () => {
  it("顶部平台只保留符合当前主题的内容，顺序和保存的选择不变", () => {
    const selected: Topic = { ...topic, scope: "selected", platforms: ["chongbuluo-latest", "nowcoder", "ithome"] }
    const responses: SourceResponse[] = [
      { id: "chongbuluo-latest", status: "success", updatedTime: now, items: [entry("跨境新规", now).item] },
      { id: "nowcoder", status: "success", updatedTime: now, items: [entry("跨境百科").item] },
      { id: "ithome", status: "success", updatedTime: now, items: [entry("其他新闻", now).item] },
    ]
    expect(topicPlatformsWithContent(responses, selected, "", now)).toEqual(["chongbuluo-latest", "nowcoder"])
    expect(selected.platforms).toEqual(["chongbuluo-latest", "nowcoder", "ithome"])
    expect(topicPlatformsWithContent([], selected, "", now)).toEqual([])
  })
  it("已排除和超出时间范围的内容不能保留空平台，未知日期仍算内容", () => {
    const responses: SourceResponse[] = [
      { id: "chongbuluo-latest", status: "success", updatedTime: now, items: [entry("跨境培训", now).item] },
      { id: "ithome", status: "success", updatedTime: now, items: [entry("跨境旧闻", now - 8 * 86400000).item] },
      { id: "nowcoder", status: "success", updatedTime: now, items: [entry("跨境百科").item] },
    ]
    expect(topicPlatformsWithContent(responses, topic, "", now)).toEqual(["nowcoder"])
  })
  it("共享原文不导致另一个有内容的平台被全部平台去重隐藏", () => {
    const item = entry("跨境消息", now).item
    const responses: SourceResponse[] = ["chongbuluo-latest", "nowcoder"].map(id => ({ id: id as "chongbuluo-latest" | "nowcoder", status: "success", updatedTime: now, items: [item] }))
    expect(topicPlatformsWithContent(responses, topic, "", now).sort()).toEqual(["chongbuluo-latest", "nowcoder"])
  })
  it("顶部搜索框筛选后，只显示仍有匹配内容的平台", () => {
    const responses: SourceResponse[] = [
      { id: "chongbuluo-latest", status: "success", updatedTime: now, items: [entry("跨境新规", now).item] },
      { id: "nowcoder", status: "success", updatedTime: now, items: [entry("跨境百科").item] },
    ]
    expect(topicPlatformsWithContent(responses, topic, "百科", now)).toEqual(["nowcoder"])
    expect(topicPlatformsWithContent(responses, topic, "不存在的内容", now)).toEqual([])
  })
  it("同一原文被多平台收录时，各平台筛选均可看到；全部平台只显示一次", () => {
    const item = entry("跨境消息", now).item
    const responses: SourceResponse[] = [{ id: "ithome", status: "success", updatedTime: now, items: [item] }, { id: "v2ex-share", status: "success", updatedTime: now, items: [item] }]
    expect(mergeTopicEntries([...responses], "all")).toHaveLength(1)
    expect(mergeTopicEntries([...responses], "v2ex-share")).toHaveLength(1)
  })
  it("成功加429明确部分失败，未返回的关键词显示处理中", () => {
    expect(searchProgressLabel([{ status: "success" }, { status: "error" }], 2)).toContain("部分搜索失败")
    expect(searchProgressLabel([{ status: "success" }], 2)).toContain("搜索中")
  })
  it("英文关键词按词界匹配，Temu不能误命中Temurin，AI仍匹配中文相邻词", () => {
    const t = { ...topic, include: ["Temu", "AI"], period: "all" as const }
    expect(filterTopicEntries([entry("Temurin版本", now), entry("temu_api", now), entry("AI时代", now)], t, now).known.map(e => e.item.title)).toEqual(["temu_api", "AI时代"])
  })
  it("搜索项目和旧缓存均显示原日期，不只给出项目更新标签", () => {
    const e = { ...entry("跨境工具", now), cached: true, item: { ...entry("跨境工具", now).item, extra: { info: "项目更新 · 8 stars" } } }
    expect(topicEntryTime(e, true)).toContain("10/21")
  })
  it("任意名称与词可保存，规范化词但不改原偏好", () => {
    const storage = new Map<string, string>([["jingman-guest-preferences", "原设置"]])
    const adapter = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => {
      storage.set(k, v)
    } }
    writeTopics(adapter, { version: 1, topics: [{ ...topic, include: [" TEMU ", "temu", "跨境"] }], activeId: topic.id })
    expect(readTopics(adapter).topics[0].include).toEqual(["TEMU", "跨境"])
    expect(storage.get("jingman-guest-preferences")).toBe("原设置")
  })
  it.each([{ ...topic, include: [] }, { ...topic, name: " " }, { ...topic, include: ["x".repeat(41)] }, { ...topic, period: "bad" }, { ...topic, extra: "bad" }])("无效设置拒绝，不静默截断", (t) => {
    expect(() => validateTopicSettings({ version: 1, topics: [t] })).toThrow()
  })
  it("重复名称、重复ID和第13个主题拒绝", () => {
    expect(() => validateTopicSettings({ version: 1, topics: [topic, { ...topic, id: "topic-two" }] })).toThrow()
    expect(() => validateTopicSettings({ version: 1, topics: Array.from({ length: 13 }, (_, i) => ({ ...topic, id: `topic-${i}`, name: `主题${i}` })) })).toThrow()
  })
  it("全平台注册表包含全部子来源，不受原栏目24个上限影响", () => {
    expect(topicSources(topic).length).toBeGreaterThan(24)
    expect(new Set(topicPlatforms.map(p => p.name)).size).toBe(topicPlatforms.length)
    expect(topicSources({ ...topic, scope: "selected", platforms: ["wallstreetcn-hot"] })).toContain("wallstreetcn-hot")
  })
  it("内容任一包含词匹配，排除优先；未知时间分开且旧时间不冒充近期", () => {
    const result = filterTopicEntries([entry("TEMU新政", now - 100), entry("跨境培训", now), entry("跨境旧闻", now - 8 * 86400000), entry("跨境消息"), entry("其他")], topic, now)
    expect(result.known.map(x => x.item.title)).toEqual(["TEMU新政"])
    expect(result.unknown.map(x => x.item.title)).toEqual(["跨境消息"])
  })
  it("站外搜索词正确编码且只返回固定平台地址", () => {
    expect(platformSearchLink("amz123", "跨境 & AI")).toBe(`https://www.amz123.com/search?keyword=${encodeURIComponent("跨境 & AI")}`)
    expect(platformSearchLink("github-trending-today", "跨境")).toContain("github.com/search?")
  })
  it("坏JSON读取为独立空设置，不修改原值；写入失败抛错让界面提示", () => {
    expect(readTopics({ getItem: () => "bad" }).topics).toEqual([])
    expect(() => writeTopics({ setItem: () => {
      throw new Error("quota")
    } }, { version: 1, topics: [topic] })).toThrow("quota")
  })
})
