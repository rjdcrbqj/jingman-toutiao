import { defineEventHandler } from "h3"
import { accountNoStore } from "../account/security"

export default defineEventHandler((event) => {
  accountNoStore(event)
  return { enable: false }
})
