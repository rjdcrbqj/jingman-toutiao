import { createError, defineEventHandler, getQuery, readBody } from "h3"
import { validatePreferencesUpdate } from "@shared/account"
import type { AccountConfig } from "../../account/config"
import type { AccountSessionService } from "../../account/session"
import { getAccountConfig } from "../../account/config"
import { accountSessionService } from "../../account/session"
import { accountNoStore, assertSameOrigin } from "../../account/security"
import { AccountStore } from "../../account/store"

export interface PreferencesHandlerDependencies {
  config: () => AccountConfig
  sessions: Pick<AccountSessionService, "requireAccount">
  store: () => AccountStore | Promise<AccountStore>
}

export function createPreferencesHandler(deps: PreferencesHandlerDependencies = {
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
    if (event.method !== "GET" && event.method !== "PATCH") throw createError({ statusCode: 405, message: "不支持的请求方法" })
    if (event.method === "PATCH") assertSameOrigin(event, deps.config())
    const { id } = await deps.sessions.requireAccount(event, true)
    if (Object.keys(getQuery(event)).length) throw createError({ statusCode: 400, message: "不支持查询参数" })
    const store = await deps.store()
    if (event.method === "GET") {
      const snapshot = await store.getPreferences(id)
      if (!snapshot) throw createError({ statusCode: 401, message: "登录已失效" })
      return snapshot
    }
    let input: ReturnType<typeof validatePreferencesUpdate>
    try {
      input = validatePreferencesUpdate(await readBody(event))
    } catch {
      throw createError({ statusCode: 400, message: "偏好请求无效" })
    }
    const updated = await store.updatePreferences(id, input.version, input.patch)
    if (updated) return updated
    const snapshot = await store.getPreferences(id)
    if (!snapshot) throw createError({ statusCode: 401, message: "登录已失效" })
    throw createError({ statusCode: 409, message: "偏好已更新，请合并本次修改", data: { snapshot } })
  })
}

export default createPreferencesHandler()
