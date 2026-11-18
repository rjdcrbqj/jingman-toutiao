import process from "node:process"
import { defineEventHandler } from "h3"

export default defineEventHandler(() => {
  const id = process.env.PROFIT_DRIVE_CLIENT_ID?.trim() ?? ""
  return { clientId: /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) ? id : "" }
})
