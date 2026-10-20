import { createError, defineEventHandler, getQuery, readBody } from "h3"
import { validateHistoryDeletion } from "@shared/account"
import { accountNoStore, assertSameOrigin } from "../../../account/security"
import { historyHandlerDependencies } from "../history"
import type { HistoryHandlerDependencies } from "../history"

export function createHistoryDeleteHandler(deps: HistoryHandlerDependencies = historyHandlerDependencies) {
  return defineEventHandler(async (event) => {
    accountNoStore(event)
    if (event.method !== "POST") throw createError({ statusCode: 405, message: "不支持的请求方法" })
    assertSameOrigin(event, deps.config())
    const { id } = await deps.sessions.requireAccount(event, true)
    if (Object.keys(getQuery(event)).length) throw createError({ statusCode: 400, message: "不支持查询参数" })
    let input: ReturnType<typeof validateHistoryDeletion>
    try {
      input = validateHistoryDeletion(await readBody(event))
    } catch {
      throw createError({ statusCode: 400, message: "历史删除请求无效" })
    }
    const store = await deps.store()
    const historyVersion = input.url === undefined ? await store.clearHistory(id) : await store.deleteReading(id, input.url)
    if (historyVersion === null) throw createError({ statusCode: 401, message: "登录已失效" })
    return { historyVersion }
  })
}

export default createHistoryDeleteHandler()
