import { Buffer } from "node:buffer"
import { describe, expect, it, vi } from "vitest"
import worker from "../scripts/amz123-upload-worker"

const route = "https://test.example/v1/amz123/2026-11-27/rankings.json"
const token = "test-upload-token"

function invoke(url: string, method: string, authorization?: string, body?: string | Uint8Array<ArrayBuffer>) {
  const storage = { put: vi.fn().mockResolvedValue(undefined) }
  const headers = new Headers(authorization ? { Authorization: authorization } : undefined)
  if (body !== undefined) headers.set("Content-Length", String(typeof body === "string" ? Buffer.byteLength(body) : body.byteLength))
  const request = new Request(url, { method, headers, body })
  return { response: worker.fetch(request, { AMZ123_UPLOAD_TOKEN: token, WEEKLY_INBOX: storage }), storage }
}

describe("aMZ123 private upload", () => {
  it("writes an authenticated JSON upload to the expected private key", async () => {
    const { response, storage } = invoke(route, "PUT", `Bearer ${token}`, "[{}]")
    expect((await response).status).toBe(201)
    expect(storage.put).toHaveBeenCalledOnce()
    expect(storage.put.mock.calls[0][0]).toBe("2026-11-27/rankings.json")
  })

  it("accepts a later weekly delivery with the same token", async () => {
    const { response, storage } = invoke(route.replace("2026-11-27", "2026-12-04"), "PUT", `Bearer ${token}`, "[]")
    expect((await response).status).toBe(201)
    expect(storage.put.mock.calls[0][0]).toBe("2026-12-04/rankings.json")
  })
  it("accepts an XLSX upload as binary", async () => {
    const body = new Uint8Array([0x50, 0x4B, 3, 4, 0])
    const { response, storage } = invoke(route.replace("json", "xlsx"), "PUT", `Bearer ${token}`, body)
    expect((await response).status).toBe(201)
    expect(storage.put.mock.calls[0][0]).toBe("2026-11-27/rankings.xlsx")
  })

  it("rejects unauthenticated writes, reads, unexpected paths and invalid formats", async () => {
    for (const [caseResult, status] of [
      [invoke(route, "PUT", undefined, "[]"), 401],
      [invoke(route, "PUT", "Bearer wrong", "[]"), 401],
      [invoke(route, "GET", `Bearer ${token}`), 405],
      [invoke(route.replace("2026-11-27", "2026-02-30"), "PUT", `Bearer ${token}`, "[]"), 404],
      [invoke(route, "PUT", `Bearer ${token}`, "{}"), 422],
      [invoke(route.replace("json", "xlsx"), "PUT", `Bearer ${token}`, "text"), 422],
    ] as const) {
      expect((await caseResult.response).status).toBe(status)
      expect(caseResult.storage.put).not.toHaveBeenCalled()
    }
  })
})
