import { defineEventHandler, readBody } from "h3"
import { phoneHandlerDependencies, phoneRequestContext } from "../../../account/phone"
import type { PhoneHandlerDependencies, PhoneVerification } from "../../../account/phone"
import { assertSameOrigin } from "../../../account/security"

export function createPhoneVerifyHandler(deps: PhoneHandlerDependencies = phoneHandlerDependencies) {
  return defineEventHandler(async (event) => {
    assertSameOrigin(event, deps.config())
    const input = await readBody<PhoneVerification>(event)
    const context = await phoneRequestContext(event, deps.sessions)
    const result = await deps.phone.verifyPhoneChallenge(input, context)
    await deps.sessions.createAccountSession(event, result.accountId)
    return { ok: true }
  })
}
export default createPhoneVerifyHandler()
