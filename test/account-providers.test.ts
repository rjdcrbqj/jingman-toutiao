import { createHash, createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"
import { createTencentSms } from "../server/account/providers/tencent-sms"
import { createTurnstile } from "../server/account/providers/turnstile"

const sms = { secretId: "test-id", secretKey: "test-secret", sdkAppId: "123", signName: "签名", templateId: "456", region: "ap-guangzhou" }
describe("tencent SMS TC3 protocol without network", () => {
  it("signs exact payload with binary HMAC derivation and one SendSms request", async () => {
    let calls = 0
    const send = createTencentSms({ config: () => sms, now: () => 1_600_000_000_000, fetch: async (url, init) => {
      calls++
      expect(url).toBe("https://sms.tencentcloudapi.com/")
      const body = String(init!.body)
      expect(JSON.parse(body)).toEqual({ PhoneNumberSet: ["+8613800138000"], SmsSdkAppId: "123", SignName: "签名", TemplateId: "456", TemplateParamSet: ["123456"] })
      const headers = new Headers(init!.headers)
      expect(headers.get("x-tc-action")).toBe("SendSms")
      expect(headers.get("x-tc-version")).toBe("2021-01-11")
      expect(headers.get("x-tc-region")).toBe("ap-guangzhou")
      const hash = (s: string) => createHash("sha256").update(s).digest("hex")
      const canonical = `POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:sms.tencentcloudapi.com\n\ncontent-type;host\n${hash(body)}`
      const scope = "2020-09-13/sms/tc3_request"
      const dateKey = createHmac("sha256", "TC3test-secret").update("2020-09-13").digest()
      const serviceKey = createHmac("sha256", dateKey).update("sms").digest()
      const signingKey = createHmac("sha256", serviceKey).update("tc3_request").digest()
      const signature = createHmac("sha256", signingKey).update(`TC3-HMAC-SHA256\n1600000000\n${scope}\n${hash(canonical)}`).digest("hex")
      expect(headers.get("authorization")).toBe(`TC3-HMAC-SHA256 Credential=test-id/${scope}, SignedHeaders=content-type;host, Signature=${signature}`)
      return Response.json({ Response: { SendStatusSet: [{ Code: "Ok" }] } })
    } })
    await send("+8613800138000", "123456")
    expect(calls).toBe(1)
  })
  it.each([Response.json({ Response: { SendStatusSet: [{ Code: "LimitExceeded" }] } }), Response.json({ Response: { Error: { Code: "AuthFailure" } } }), new Response("failed", { status: 500 })])("rejects provider failures without retry or sensitive details %#", async (response) => {
    let calls = 0
    const send = createTencentSms({ config: () => sms, fetch: async () => {
      calls++
      return response
    } })
    await expect(send("+8613800138000", "123456")).rejects.toThrow("短信发送失败")
    expect(calls).toBe(1)
  })
  it("does not send without complete config", async () => {
    const send = createTencentSms({ config: () => undefined, fetch: async () => {
      throw new Error("must not call")
    } })
    await expect(send("+8613800138000", "123456")).rejects.toMatchObject({ statusCode: 503 })
  })
  it("discards sensitive network error messages, request options and causes", async () => {
    const send = createTencentSms({ config: () => sms, fetch: async () => {
      throw Object.assign(new Error("test-secret +8613800138000 123456"), { cause: { headers: { Authorization: "credential-secret" }, body: "123456" } })
    } })
    const error = await send("+8613800138000", "123456").catch(error => error)
    expect(error.statusCode).toBe(502)
    expect(error.message).toBe("短信发送失败，请稍后重试")
    expect(JSON.stringify(error)).not.toMatch(/test-secret|13800138000|123456|credential-secret/)
    // H3 createError 把安全的构造参数保留为 cause；不能携带原始网络错误。
    expect(error.cause).toEqual({ statusCode: 502, message: "短信发送失败，请稍后重试" })
  })
})
describe("turnstile validation without network", () => {
  it("requires provider success, configured hostname and purpose-specific action", async () => {
    const verify = createTurnstile({ config: () => ({ secretKey: "private", hostname: "news.example" }), fetch: async (url, init) => {
      expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify")
      expect(JSON.parse(String(init!.body))).toEqual({ secret: "private", response: "token", remoteip: "192.0.2.1" })
      return Response.json({ success: true, hostname: "news.example", action: "phone_bind" })
    } })
    await expect(verify("token", "192.0.2.1", "phone_bind")).resolves.toBeUndefined()
    await expect(verify("token", "192.0.2.1", "phone_login")).rejects.toMatchObject({ statusCode: 400 })
  })
  it.each([{ success: false, hostname: "news.example", action: "phone_login" }, { success: true, hostname: "evil.example", action: "phone_login" }, { success: true, hostname: "news.example", action: "wrong" }])("rejects untrusted results %#", async (body) => {
    const verify = createTurnstile({ config: () => ({ secretKey: "private", hostname: "news.example" }), fetch: async () => Response.json(body) })
    await expect(verify("token", "192.0.2.1")).rejects.toMatchObject({ statusCode: 400 })
  })
  it("rejects empty/oversize tokens before sending", async () => {
    const verify = createTurnstile({ config: () => ({ secretKey: "private", hostname: "news.example" }), fetch: async () => {
      throw new Error("must not call")
    } })
    for (const token of ["", "x".repeat(2049)]) await expect(verify(token, "192.0.2.1")).rejects.toMatchObject({ statusCode: 400 })
  })
})
