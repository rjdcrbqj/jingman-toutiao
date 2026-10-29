import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createDatabase } from "db0"
import sqlite from "db0/connectors/better-sqlite3"
import { emptyLayout, layoutSources, moveItem, rebaseLayout, validateLayout } from "../shared/portal-layout"
import { validatePreferencesPatch } from "../shared/account"
import { GUEST_PREFERENCES_KEY, readGuestPreferences, saveGuestPreferences } from "../shared/account-client-state"
import { AccountStore } from "../server/account/store"
import type { CustomModule, PortalLayout } from "../shared/portal-layout"
import type { AccountPreferences } from "../shared/account"

it("旧设备的今日热点列表排除非跨境来源并保留跨境来源顺序，其他栏目不受影响", () => {
  const layout = validateLayout({ version: 1, views: { hottest: ["ithome", "dny123", "aihot", "amz123", "nowcoder"], focus: ["ithome", "aihot"] }, modules: [] })
  expect(layoutSources("hottest", ["amz123"], layout)).toEqual(["dny123", "amz123"])
  expect(layoutSources("focus", [], layout)).toEqual(["ithome", "aihot"])
  expect(layout.views.hottest).toEqual(["ithome", "dny123", "aihot", "amz123", "nowcoder"])
  expect(layoutSources("hottest", ["amz123"], { ...layout, views: { hottest: [] } })).toEqual([])
})

describe("自定义平台与栏目", () => {
  it("政策发布置于末尾，旧商务部入口升级并去重，保留其他平台顺序和明确清空设置", () => {
    const layout = validateLayout({ version: 1, views: { hottest: ["amz123", "dny123", "mofcom", "policy"] }, modules: [] })
    expect(layoutSources("hottest", [], layout)).toEqual(["amz123", "dny123", "policy"])
    expect(layout.views.hottest).toEqual(["amz123", "dny123", "mofcom", "policy"])
    expect(layoutSources("hottest", [], { ...layout, views: { hottest: [] } })).toEqual([])
    expect(layoutSources("hottest", [], { ...layout, views: { hottest: ["amz123", "policy"] } })).toEqual(["amz123", "policy"])
    expect(layoutSources("hottest", [], { ...layout, views: { hottest: ["policy", "dny123", "amz123"] } })).toEqual(["dny123", "amz123", "policy"])
  })
  it("移动微博到百度前面，保留其他平台的顺序且不改变输入", () => {
    const ids = ["nowcoder", "chongbuluo-hot", "ithome"]
    expect(moveItem(ids, "chongbuluo-hot", "nowcoder")).toEqual(["chongbuluo-hot", "nowcoder", "ithome"])
    expect(moveItem(ids, "nowcoder", "ithome", "after")).toEqual(["chongbuluo-hot", "ithome", "nowcoder"])
    expect(moveItem(ids, "missing", "nowcoder")).toEqual(ids)
    expect(moveItem(ids, "nowcoder", "nowcoder")).toEqual(ids)
    expect(ids).toEqual(["nowcoder", "chongbuluo-hot", "ithome"])
  })
  it("每个栏目单独保存选择与排序，允许明确清空和恢复默认", () => {
    const l: PortalLayout = { ...emptyLayout(), views: { china: ["chongbuluo-hot", "nowcoder"], tech: [] } }
    expect(layoutSources("china", ["nowcoder", "chongbuluo-hot"], l)).toEqual(["chongbuluo-hot", "nowcoder"])
    expect(layoutSources("tech", ["ithome"], l)).toEqual([])
    expect(layoutSources("finance", ["amz123"], l)).toEqual(["amz123"])
  })
  it("接受命名栏目与活动栏目，并使用深复制", () => {
    const input = { version: 1, views: { hottest: ["chongbuluo-hot", "nowcoder"] }, modules: [{ id: "module-ai", name: " AIhot ", sources: ["aihot"] }], activeModule: "module-ai" }
    const layout = validateLayout(input)
    expect(layout.modules[0].name).toBe("AIhot")
    input.modules[0].sources.push("nowcoder")
    expect(layout.modules[0].sources).toEqual(["aihot"])
    expect(validatePreferencesPatch({ layout })).toEqual({ layout })
  })
  it.each([
    null,
    [],
    { ...emptyLayout(), version: 2 },
    { ...emptyLayout(), views: { constructor: ["nowcoder"] } },
    { ...emptyLayout(), views: { china: ["unknown"] } },
    { ...emptyLayout(), views: { china: ["chongbuluo-hot", "chongbuluo-hot"] } },
    { ...emptyLayout(), views: { china: Array.from({ length: 25 }, () => "chongbuluo-hot") } },
    { ...emptyLayout(), activeModule: "module-missing" },
    { ...emptyLayout(), modules: [{ id: "../x", name: "test", sources: ["aihot"] }] },
    { ...emptyLayout(), modules: [{ id: "module-a", name: " ", sources: ["aihot"] }] },
    { ...emptyLayout(), modules: [{ id: "module-a", name: "x".repeat(25), sources: ["aihot"] }] },
    { ...emptyLayout(), modules: [{ id: "module-a", name: "test", sources: ["constructor"] }] },
    { ...emptyLayout(), modules: Array.from({ length: 13 }, (_, i) => ({ id: `module-${i}`, name: String(i), sources: ["aihot"] })) },
    { ...emptyLayout(), modules: [{ id: "module-a", name: "AI", sources: ["aihot"] }, { id: "module-a", name: "AI2", sources: ["aihot"] }] },
    { ...emptyLayout(), modules: [{ id: "module-a", name: "AI", sources: ["aihot"] }, { id: "module-b", name: " ai ", sources: ["aihot"] }] },
  ].map(input => ({ input })))("拒绝畸形、无效或过大的布局 %j", ({ input }) => expect(() => validateLayout(input)).toThrow())
  it("发生冲突时只修改本次操作的栏目，保留另一设备新增的模块", () => {
    const before = emptyLayout()
    const fresh: PortalLayout = { ...emptyLayout(), views: { tech: ["ithome"] }, modules: [{ id: "module-commerce", name: "跨境电商", sources: ["amz123"] }] }
    const changed: PortalLayout = { ...emptyLayout(), views: { hottest: ["chongbuluo-hot", "nowcoder"] } }
    expect(rebaseLayout(before, changed, fresh)).toEqual({ ...fresh, views: { ...fresh.views, ...changed.views } })
  })
  it("删掉明确删除的模块，保留远端新增和未修改的模块字段", () => {
    const a: CustomModule = { id: "module-a", name: "旧名", sources: ["aihot"] }
    const b: CustomModule = { id: "module-b", name: "跨境电商", sources: ["amz123"] }
    const before = { ...emptyLayout(), modules: [a, b] }
    const local: PortalLayout = { ...emptyLayout(), modules: [{ ...a, sources: ["aihot", "ithome"] }] }
    const fresh: PortalLayout = { ...emptyLayout(), modules: [{ ...a, name: "远端改名" }, b, { id: "module-c", name: "新闻", sources: ["nowcoder"] }] }
    expect(rebaseLayout(before, local, fresh).modules).toEqual([{ ...local.modules[0], name: "远端改名" }, fresh.modules[2]])
  })
  it("刷新游客设置后仍保留布局，旧版游客设置继续兼容", () => {
    const map = new Map()
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v), removeItem: (k: string) => map.delete(k) }
    const p: AccountPreferences = { focus: [], theme: "dark", column: "hottest", layout: { ...emptyLayout(), views: { hottest: ["chongbuluo-hot", "nowcoder"] } } }
    saveGuestPreferences(storage, p)
    expect(readGuestPreferences(storage)).toEqual(p)
    storage.setItem(GUEST_PREFERENCES_KEY, JSON.stringify({ focus: ["nowcoder"], theme: "light", column: "tech" }))
    expect(readGuestPreferences(storage)).toEqual({ focus: ["nowcoder"], theme: "light", column: "tech" })
  })
  it("两设备同时新增同名栏目时保留两个模块，并给冲突名称加后缀", () => {
    const before = emptyLayout()
    const local: PortalLayout = { ...emptyLayout(), modules: [{ id: "module-a", name: "AI", sources: ["aihot"] }] }
    const fresh: PortalLayout = { ...emptyLayout(), modules: [{ id: "module-b", name: "AI", sources: ["ithome"] }] }
    const merged = rebaseLayout(before, local, fresh)
    expect(merged.modules).toHaveLength(2)
    expect(merged.modules.find(m => m.id === "module-b")?.name).toBe("AI")
    expect(new Set(merged.modules.map(m => m.name)).size).toBe(2)
  })
  it("容量冲突时拒绝合并，不能静默丢掉云端已保存的第12个栏目", () => {
    const modules: CustomModule[] = Array.from({ length: 11 }, (_, i) => ({ id: `module-${i}`, name: String(i), sources: ["aihot"] }))
    const before = { ...emptyLayout(), modules }
    const local: PortalLayout = { ...before, modules: [...modules, { id: "module-local", name: "本机", sources: ["aihot"] }] }
    const fresh: PortalLayout = { ...before, modules: [...modules, { id: "module-remote", name: "远端", sources: ["amz123"] }] }
    const saved = structuredClone(fresh)
    expect(() => rebaseLayout(before, local, fresh)).toThrow("未保存")
    expect(fresh).toEqual(saved)
  })
  it("sQLite隔离不同账号、CAS冲突不覆盖布局，迁移不改原偏好和cache", async () => {
    const db = createDatabase(sqlite({ name: ":memory:" }))
    try {
      await db.exec(readFileSync("migrations/0001_accounts.sql", "utf8"))
      await db.exec("CREATE TABLE cache (id TEXT PRIMARY KEY, data TEXT); INSERT INTO cache VALUES ('baidu', 'kept')")
      const store = new AccountStore(db)
      await store.createAccount("a")
      await store.createAccount("b")
      await db.exec(readFileSync("migrations/0003_portal_layout.sql", "utf8"))
      expect((await store.getPreferences("a"))?.preferences).toEqual({ focus: [], theme: "auto", column: "hottest" })
      const layout: PortalLayout = { ...emptyLayout(), views: { hottest: ["chongbuluo-hot", "nowcoder"] } }
      expect((await store.updatePreferences("a", 0, { layout }))?.preferences.layout).toEqual(layout)
      expect(await store.updatePreferences("a", 0, { layout: emptyLayout() })).toBeNull()
      expect((await store.getPreferences("b"))?.preferences.layout).toBeUndefined()
      expect(await store.get("SELECT data FROM cache WHERE id = 'baidu'")).toEqual({ data: "kept" })
    } finally {
      await db.dispose()
    }
  })
})
