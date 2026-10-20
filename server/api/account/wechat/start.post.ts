import { createError, defineEventHandler, readBody } from "h3"
import { wechatFlow } from "../../../account/wechat-flow"
import type { WechatFlow } from "../../../account/wechat-flow"
import type { AccountConfig } from "../../../account/config"
import { getAccountConfig } from "../../../account/config"
import { assertSameOrigin } from "../../../account/security"

export function createWechatStartHandler(flow: WechatFlow = wechatFlow, readConfig: () => AccountConfig = getAccountConfig) {
  return defineEventHandler(async (event) => {
    assertSameOrigin(event, readConfig())
    const input = await readBody<{ purpose: "login" | "bind" }>(event)
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => key !== "purpose") || (input.purpose !== "login" && input.purpose !== "bind")) throw createError({ statusCode: 400, message: "请求参数无效" })
    return { url: await flow.startWechat(event, input.purpose) }
  })
}
export default createWechatStartHandler()
