import { createError, defineEventHandler, getQuery, readBody } from "h3"
import { validateHistoryDeletion, validateReadingInput } from "@shared/account"
import { getAccountConfig } from "../../account/config"
import { accountSessionService } from "../../account/session"
import { accountNoStore, assertSameOrigin } from "../../account/security"
import { AccountStore } from "../../account/store"
import type { PreferencesHandlerDependencies } from "./preferences"

export interface HistoryHandlerDependencies extends PreferencesHandlerDependencies {
  now?: () => number
}

export function createHistoryHandler(deps: HistoryHandlerDependencies = {
  config: getAccountConfig,
  sessions: accountSessionService,
  store: () => {
    const db = useDatabase()
    if (!db) throw createError({ statusCode: 503, message: "账号数据库不可用" })
    return new AccountStore(db)
  },
}) {
  return defineEventHandler(async (event) => {
    accountNoStore(event)
    if (!["GET", "POST", "DELETE"].includes(event.method)) throw createError({ statusCode: 405, message: "不支持的请求方法" })
    if (event.method !== "GET") assertSameOrigin(event, deps.config())
    const { id } = await deps.sessions.requireAccount(event)
    if (Object.keys(getQuery(event)).length) throw createError({ statusCode: 400, message: "不支持查询参数" })
    const store = await deps.store()
    if (event.method === "DELETE") {
      let input: ReturnType<typeof validateHistoryDeletion>
      try {
        input = validateHistoryDeletion(await readBody(event))
      } catch {
        throw createError({ statusCode: 400, message: "历史删除请求无效" })
      }
      const historyVersion = input.url === undefined ? await store.clearHistory(id) : await store.deleteReading(id, input.url)
      if (historyVersion === null) throw createError({ statusCode: 401, message: "登录已失效" })
      return { historyVersion }
    }
    let stale = false
    if (event.method === "POST") {
      let input: ReturnType<typeof validateReadingInput>
      try {
        input = validateReadingInput(await readBody(event))
      } catch {
        throw createError({ statusCode: 400, message: "阅读记录请求无效" })
      }
      const result = await store.addReading(id, input, (deps.now ?? Date.now)())
      if (result === "missing") throw createError({ statusCode: 401, message: "登录已失效" })
      stale = result === "stale"
    }
    const snapshot = await store.getHistory(id)
    if (!snapshot) throw createError({ statusCode: 401, message: "登录已失效" })
    if (stale) throw createError({ statusCode: 409, message: "阅读记录已删除，请刷新历史", data: { snapshot } })
    return snapshot
  })
}

export default createHistoryHandler()
