import type { ColumnID, SourceID } from "./types"
import { columns } from "./metadata"
import { sources } from "./sources"
import type { PortalLayout } from "./portal-layout"
import { validateLayout } from "./portal-layout"
import { withoutRetiredSources } from "./retired-sources"

export interface AccountPreferences {
  focus: SourceID[]
  theme: "dark" | "light" | "auto"
  column: ColumnID
  layout?: PortalLayout
}

export interface PreferencesSnapshot {
  preferences: AccountPreferences
  version: number
}

export interface ReadingInput {
  requestId: string
  historyVersion: number
  sourceId: SourceID
  title: string
  url: string
}

export type ReadingEntry = Omit<ReadingInput, "historyVersion"> & { viewedAt: number }
export interface HistorySnapshot {
  historyVersion: number
  entries: ReadingEntry[]
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("无效的数据对象")
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error("包含不支持的字段")
  return value as Record<string, unknown>
}

function source(value: unknown): value is SourceID {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(sources, value)
}

export function validatePreferencesPatch(value: unknown): Partial<AccountPreferences> {
  const input = object(value, ["focus", "theme", "column", "layout"])
  const result: Partial<AccountPreferences> = {}
  if ("layout" in input) result.layout = validateLayout(input.layout)
  if ("focus" in input) {
    input.focus = withoutRetiredSources(input.focus)
    if (!Array.isArray(input.focus) || input.focus.length > 500 || !input.focus.every(source)
      || new Set(input.focus).size !== input.focus.length) {
      throw new Error("无效的关注来源")
    }
    result.focus = [...input.focus]
  }
  if ("theme" in input) {
    if (input.theme !== "dark" && input.theme !== "light" && input.theme !== "auto") throw new Error("无效的主题")
    result.theme = input.theme
  }
  if ("column" in input) {
    if (typeof input.column !== "string" || !Object.prototype.hasOwnProperty.call(columns, input.column)) throw new Error("无效的栏目")
    result.column = input.column as ColumnID
  }
  return result
}

export function validatePreferencesUpdate(value: unknown): { version: number, patch: Partial<AccountPreferences> } {
  const input = object(value, ["version", "patch"])
  if (!Number.isSafeInteger(input.version) || (input.version as number) < 0) throw new Error("无效的偏好版本")
  return { version: input.version as number, patch: validatePreferencesPatch(input.patch) }
}

/** 冲突后以最新快照为基础，只重放用户明确修改的偏好字段。 */
export function mergePreferences(snapshot: PreferencesSnapshot, patch: Partial<AccountPreferences>): AccountPreferences {
  const input = validatePreferencesPatch(patch)
  return { ...snapshot.preferences, focus: [...snapshot.preferences.focus], ...input }
}

function readingURL(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) throw new Error("无效或过长的网址")
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("无效的网址")
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("仅支持 HTTP(S) 原文网址")
  return value
}

export function validateHistoryDeletion(value: unknown): { url?: string } {
  const input = object(value, ["url"])
  return "url" in input ? { url: readingURL(input.url) } : {}
}

export function validateReadingInput(value: unknown): ReadingInput {
  const input = object(value, ["requestId", "historyVersion", "sourceId", "title", "url"])
  if (typeof input.requestId !== "string" || !/^[\w-]{8,128}$/.test(input.requestId)) throw new Error("无效的请求标识")
  if (!Number.isSafeInteger(input.historyVersion) || (input.historyVersion as number) < 0) throw new Error("无效的历史版本")
  if (!source(input.sourceId)) throw new Error("无效的资讯来源")
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 500) throw new Error("无效或过长的标题")
  return {
    requestId: input.requestId,
    historyVersion: input.historyVersion as number,
    sourceId: input.sourceId,
    title: input.title,
    url: readingURL(input.url),
  }
}
