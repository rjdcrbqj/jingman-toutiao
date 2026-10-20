import type { ColumnID, SourceID } from "./types"
import { columns } from "./metadata"
import { sources } from "./sources"

export interface AccountPreferences {
  focus: SourceID[]
  theme: "dark" | "light" | "auto"
  column: ColumnID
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
  const input = object(value, ["focus", "theme", "column"])
  const result: Partial<AccountPreferences> = {}
  if ("focus" in input) {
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

export function validateReadingInput(value: unknown): ReadingInput {
  const input = object(value, ["requestId", "historyVersion", "sourceId", "title", "url"])
  if (typeof input.requestId !== "string" || !/^[\w-]{8,128}$/.test(input.requestId)) throw new Error("无效的请求标识")
  if (!Number.isSafeInteger(input.historyVersion) || (input.historyVersion as number) < 0) throw new Error("无效的历史版本")
  if (!source(input.sourceId)) throw new Error("无效的资讯来源")
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 500) throw new Error("无效或过长的标题")
  if (typeof input.url !== "string" || input.url.length > 2048) throw new Error("无效或过长的网址")
  let url: URL
  try {
    url = new URL(input.url)
  } catch {
    throw new Error("无效的网址")
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("仅支持 HTTP(S) 原文网址")
  return {
    requestId: input.requestId,
    historyVersion: input.historyVersion as number,
    sourceId: input.sourceId,
    title: input.title,
    url: input.url,
  }
}
