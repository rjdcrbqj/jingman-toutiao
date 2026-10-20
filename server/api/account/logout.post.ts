import { defineEventHandler } from "h3"
import { accountSessionService } from "../../account/session"
import type { AccountSessionService } from "../../account/session"

export function createAccountLogoutHandler(service: AccountSessionService = accountSessionService) {
  return defineEventHandler(async (event) => {
    await service.revokeAccountSession(event)
    return { ok: true }
  })
}

export default createAccountLogoutHandler()
