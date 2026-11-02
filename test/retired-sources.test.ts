import { expect, it } from "vitest"
import { sources } from "../shared/sources"
import { getViewSources } from "../shared/portal"
import { validatePreferencesPatch } from "../shared/account"
import { validateSearchRequest } from "../server/search/service"

const retired = ["zhihu", "weibo", "douyin", "toutiao", "baidu", "bilibili", "bilibili-hot-search", "thepaper", "ifeng", "tencent", "tencent-hot", "iqiyi", "iqiyi-hot-ranklist", "douban", "tieba", "marketplacepulse", "xiaoyuzhou", "xiaoyuzhou-ai", "xiaoyuzhou-crossborder"]
it("removes exactly the specified source families and prioritizes official finance sources", () => {
  for (const id of retired) expect(Object.hasOwn(sources, id)).toBe(false)
  expect(getViewSources("china", []).map(id => sources[id].name).filter((x, i, all) => all.indexOf(x) === i).sort()).toEqual(["牛客", "虫部落", "Freebuf", "腾讯视频"].sort())
  expect(getViewSources("finance", [])).toEqual(["mofcom", "policy", "amz123", "dny123", "cifnews", "ikjzd"])
})
it("migrates only retired references and preserves empty custom modules across rereads", () => {
  const value = { focus: ["weibo", "marketplacepulse", "xiaoyuzhou-ai", "xiaoyuzhou-crossborder", "amz123"], theme: "light", layout: { version: 1, views: { finance: ["amz123", "baidu", "policy"] }, modules: [{ id: "module-old", name: "旧栏目", sources: ["zhihu"] }], activeModule: "module-old" } }
  const migrated = validatePreferencesPatch(value)
  expect(migrated.focus).toEqual(["amz123"])
  expect(migrated.theme).toBe("light")
  expect(migrated.layout?.views.finance).toEqual(["amz123", "policy"])
  expect(migrated.layout?.modules[0].sources).toEqual([])
  expect(validatePreferencesPatch(migrated)).toEqual(migrated)
  expect(() => validatePreferencesPatch({ focus: ["invented-platform"] })).toThrow()
})
it("rejects retired keyword search providers before fetching", () => {
  for (const platform of ["weibo", "baidu", "tieba"]) expect(() => validateSearchRequest({ platform, q: "跨境", period: "7d", sort: "latest" })).toThrow()
})
