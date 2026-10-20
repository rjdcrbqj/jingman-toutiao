import { defineEventHandler, getQuery, sendRedirect } from "h3"
import { wechatFlow } from "../../../account/wechat-flow"
import type { WechatFlow } from "../../../account/wechat-flow"
import { accountNoStore } from "../../../account/security"

export function createWechatCallbackHandler(flow: WechatFlow = wechatFlow) {
  return defineEventHandler(async (event) => {
    accountNoStore(event)
    const query = getQuery(event)
    if (Object.keys(query).some(key => !["code", "state"].includes(key)) || (query.code !== undefined && typeof query.code !== "string") || typeof query.state !== "string") return sendRedirect(event, flow.errorURL(), 302)
    return sendRedirect(event, await flow.finishWechat(event, query.code ?? "", query.state), 302)
  })
}
export default createWechatCallbackHandler()
