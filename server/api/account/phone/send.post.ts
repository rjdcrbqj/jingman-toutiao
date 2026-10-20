import { defineEventHandler, readBody, setHeader } from "h3"
import { phoneHandlerDependencies, phoneRequestContext } from "../../../account/phone"
import type { PhoneHandlerDependencies, PhoneInput } from "../../../account/phone"
import { assertSameOrigin } from "../../../account/security"

export function createPhoneSendHandler(deps: PhoneHandlerDependencies = phoneHandlerDependencies) {
  return defineEventHandler(async (event) => {
    assertSameOrigin(event, deps.config())
    const input = await readBody<PhoneInput>(event)
    const context = await phoneRequestContext(event, deps.sessions, true, input?.purpose === "bind")
    try {
      return await deps.phone.sendPhoneChallenge(input, context)
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 429) setHeader(event, "Retry-After", 60)
      throw error
    }
  })
}
export default createPhoneSendHandler()
