import { createError, defineEventHandler } from "h3"
import { accountNoStore } from "../../account/security"

export default defineEventHandler((event) => {
  accountNoStore(event)
  throw createError({ statusCode: 410, message: "GitHub登录已停用" })
})
