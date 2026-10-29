import type { ColumnID, SourceID } from "./types"
import { columns } from "./metadata"
import { sources } from "./sources"
import { hottestPrioritySources } from "./portal"
import { withoutRetiredSources } from "./retired-sources"

export interface CustomModule {
  id: string
  name: string
  sources: SourceID[]
}
export interface PortalLayout {
  version: 1
  views: Partial<Record<ColumnID, SourceID[]>>
  modules: CustomModule[]
  activeModule?: string
}
export const emptyLayout = (): PortalLayout => ({ version: 1, views: {}, modules: [] })
function record(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.keys(v).some(k => !keys.includes(k))) throw new Error("自定义设置格式不正确")
  return v as Record<string, unknown>
}
function sourceList(v: unknown): SourceID[] {
  v = withoutRetiredSources(v)
  if (!Array.isArray(v) || v.length > 24 || new Set(v).size !== v.length
    || !v.every(id => typeof id === "string" && Object.prototype.hasOwnProperty.call(sources, id) && !sources[id as SourceID].redirect)) {
    throw new Error("请选择有效平台，每个栏目最多24个平台")
  }
  return [...v]
}
export function validateLayout(value: unknown): PortalLayout {
  const v = record(value, ["version", "views", "modules", "activeModule"])
  if (v.version !== 1) throw new Error("不支持的自定义设置版本")
  const views = record(v.views, Object.keys(columns))
  const result = emptyLayout()
  for (const key of Object.keys(views)) result.views[key as ColumnID] = sourceList(views[key])
  if (!Array.isArray(v.modules) || v.modules.length > 12) throw new Error("最多添加12个自定义栏目")
  result.modules = v.modules.map((raw) => {
    const m = record(raw, ["id", "name", "sources"])
    if (typeof m.id !== "string" || !/^module-[\w-]{1,50}$/.test(m.id)) throw new Error("无效的栏目标识")
    if (typeof m.name !== "string" || !m.name.trim() || m.name.trim().length > 24 || [...m.name].some(c => c.charCodeAt(0) < 32)) throw new Error("栏目名称请输入1至24个字符")
    const ids = sourceList(m.sources)
    return { id: m.id, name: m.name.trim(), sources: ids }
  })
  if (new Set(result.modules.map(m => m.id)).size !== result.modules.length
    || new Set(result.modules.map(m => m.name.toLowerCase())).size !== result.modules.length) {
    throw new Error("栏目名称或标识已存在")
  }
  if (v.activeModule !== undefined) {
    if (!result.modules.some(m => m.id === v.activeModule)) throw new Error("当前自定义栏目已不存在")
    result.activeModule = v.activeModule as string
  }
  return result
}
export function layoutSources(view: ColumnID, defaults: SourceID[], layout: PortalLayout): SourceID[] {
  const ids = layout.views[view] ?? defaults
  if (view !== "hottest") return [...ids]
  const migrated = ids.map(id => id === "mofcom" ? "policy" : id)
  const filtered = [...new Set(migrated.filter(id => hottestPrioritySources.includes(id)))]
  return [...filtered.filter(id => id !== "policy"), ...filtered.filter(id => id === "policy")]
}
export function moveItem<T extends string>(items: readonly T[], moving: T, target: T, edge: "before" | "after" = "before"): T[] {
  if (moving === target || !items.includes(moving) || !items.includes(target)) return [...items]
  const result = items.filter(id => id !== moving)
  result.splice(result.indexOf(target) + (edge === "after" ? 1 : 0), 0, moving)
  return result
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export class LayoutCapacityError extends Error {
  constructor() {
    super("另一设备已将栏目加满，本次栏目设置未保存，请删除一个栏目后再添加。")
  }
}
/** Preserve unrelated device edits; reapply only the local views/module fields that changed. */
export function rebaseLayout(before: PortalLayout, changed: PortalLayout, fresh: PortalLayout): PortalLayout {
  const result = structuredClone(fresh)
  for (const view of Object.keys(columns) as ColumnID[]) {
    if (!same(before.views[view], changed.views[view])) {
      if (changed.views[view] === undefined) delete result.views[view]
      else result.views[view] = [...changed.views[view]!]
    }
  }
  const removed = new Set(before.modules.filter(m => !changed.modules.some(x => x.id === m.id)).map(m => m.id))
  let modules = fresh.modules.filter(m => !removed.has(m.id)).map(m => ({ ...m, sources: [...m.sources] }))
  for (const m of changed.modules) {
    const previous = before.modules.find(x => x.id === m.id)
    const i = modules.findIndex(x => x.id === m.id)
    if (!previous) {
      if (i < 0) modules.push(structuredClone(m))
    } else if (i >= 0) {
      if (m.name !== previous.name) modules[i].name = m.name
      if (!same(m.sources, previous.sources)) modules[i].sources = [...m.sources]
    }
  }
  if (!same(before.modules.map(m => m.id), changed.modules.map(m => m.id))) {
    const order = changed.modules.map(m => m.id)
    modules = [...order.flatMap(id => modules.filter(m => m.id === id)), ...modules.filter(m => !order.includes(m.id))]
  }
  if (modules.length > 12) throw new LayoutCapacityError()
  result.modules = modules
  // Keep unchanged remote names when two devices independently add the same title.
  const unchanged = result.modules.filter(m => fresh.modules.some(f => f.id === m.id && f.name === m.name))
  const namingOrder = [...unchanged, ...result.modules.filter(m => !unchanged.includes(m))]
  const usedNames = new Set<string>()
  for (const module of namingOrder) {
    const original = module.name
    let suffix = 2
    while (usedNames.has(module.name.toLowerCase())) module.name = `${original.slice(0, 18)}（${suffix++}）`
    usedNames.add(module.name.toLowerCase())
  }
  if (before.activeModule !== changed.activeModule) {
    if (changed.activeModule) result.activeModule = changed.activeModule
    else delete result.activeModule
  }
  if (!result.modules.some(m => m.id === result.activeModule)) delete result.activeModule
  return validateLayout(result)
}
