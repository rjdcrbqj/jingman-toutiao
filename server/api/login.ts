import { createError, defineEventHandler } from "h3"
import { accountNoStore } from "../account/security"

export default defineEventHandler((event) => {
  accountNoStore(event)
  throw createError({ statusCode: 410, message: "旧登录入口已停用" })
})
