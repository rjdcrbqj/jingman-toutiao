import { describe, expect, it } from "vitest"
import { originSources } from "../shared/pre-sources"
import * as topic from "../shared/topic"

describe("跨境资讯来源接入", () => {
  it.each([
    ["dny123", "DNY123", "https://www.dny123.com/t"],
    ["cifnews", "雨果跨境", "https://www.cifnews.com/"],
    ["ikjzd", "跨境知道", "https://www.ikjzd.com/"],
    ["marketplacepulse", "Marketplace Pulse", "https://www.marketplacepulse.com/"],
    ["mofcom", "商务部", "https://www.mofcom.gov.cn/zcfb/index.html"],
  ])("注册可实际获取的来源 %s，栏目选择使用正确官网", (id, name, home) => {
    expect(Reflect.get(originSources, id)).toMatchObject({ name, home, column: "finance", type: "realtime" })
  })
  it("主题默认获取新增资讯订阅，保持旧热点列表为可选，不将订阅匹配当站内搜索", () => {
    const select = Reflect.get(topic, "topicFeedSources")
    expect(select).toBeTypeOf("function")
    expect(select(["policy", "cifnews", "ikjzd", "marketplacepulse", "mofcom", "nowcoder"], false)).toEqual(["policy", "cifnews", "ikjzd", "marketplacepulse", "mofcom"])
    expect(select(["mofcom"], false)).toEqual(["mofcom"])
    expect(select(["nowcoder"], false)).toEqual([])
    expect(select(["cifnews", "nowcoder"], true)).toEqual(["cifnews", "nowcoder"])
  })
  it("受限来源不伪装成可用平台", () => {
    expect(Reflect.get(originSources, "ebrun")).toBeUndefined()
    expect(Reflect.get(originSources, "shopee")).toBeUndefined()
  })
  it("全部平台自动覆盖新来源，指定平台和原有主题配置保持原样", () => {
    const saved = { id: "topic-crossborder", name: "跨境电商", include: ["跨境电商"], exclude: [], scope: "all", platforms: ["amz123"], period: "30d", sort: "latest" }
    const settings = { version: 1, topics: [saved], activeId: saved.id }
    const before = JSON.stringify(settings)
    const parsed = topic.validateTopicSettings(settings)
    expect(topic.topicSources(parsed.topics[0])).toContain("cifnews")
    expect(topic.topicPlatformIds(parsed.topics[0])).toContain("mofcom")
    const selected = topic.validateTopicSettings({ ...settings, topics: [{ ...saved, scope: "selected" }] })
    expect(topic.topicSources(selected.topics[0])).toEqual(["amz123"])
    expect(JSON.stringify(settings)).toBe(before)
  })
})
