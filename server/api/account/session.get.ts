import { defineEventHandler } from "h3"
import { accountSessionService } from "../../account/session"
import type { AccountSessionService } from "../../account/session"

export function createAccountSessionHandler(service: AccountSessionService = accountSessionService) {
  return defineEventHandler(event => service.getSession(event))
}

export default createAccountSessionHandler()
