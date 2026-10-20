import { defineEventHandler, getRequestURL } from "h3"
import { accountNoStore, assertSameOrigin } from "../account/security"

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  // 旧新闻缓存分支用此标记允许游客主动刷新，与账号服务是否配置无关。
  if (path === "/api/s" || path.startsWith("/api/s/")) event.context.disabledLogin = true
  if (path === "/api/account" || path.startsWith("/api/account/")) {
    accountNoStore(event)
    if (!["GET", "HEAD", "OPTIONS"].includes(event.method)) assertSameOrigin(event)
  }
})
