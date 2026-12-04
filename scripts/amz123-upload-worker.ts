import { Buffer } from "node:buffer"
import { timingSafeEqual } from "node:crypto"

interface UploadEnvironment {
  AMZ123_UPLOAD_TOKEN?: string
  WEEKLY_INBOX: { put: (key: string, value: ArrayBuffer) => Promise<void> }
}

const prefix = "/v1/amz123/"
const deliveryPath = /^(\d{4}-\d{2}-\d{2})\/rankings\.(?:json|xlsx)$/
const maxBytes = 20 * 1024 * 1024

function authenticated(request: Request, token?: string) {
  if (!token) return false
  const supplied = Buffer.from(request.headers.get("Authorization") ?? "")
  const expected = Buffer.from(`Bearer ${token}`)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

export default {
  async fetch(request: Request, env: UploadEnvironment): Promise<Response> {
    const path = new URL(request.url).pathname
    const key = path.slice(prefix.length)
    const date = path.startsWith(prefix) ? deliveryPath.exec(key)?.[1] : undefined
    const timestamp = date ? Date.parse(date) : Number.NaN
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
      return Response.json({ error: "Unknown upload path" }, { status: 404 })
    }
    if (request.method !== "PUT") {
      return Response.json({ error: "Use PUT" }, { status: 405, headers: { Allow: "PUT" } })
    }
    if (!authenticated(request, env.AMZ123_UPLOAD_TOKEN)) {
      return Response.json({ error: "Upload token required" }, { status: 401 })
    }

    const length = request.headers.get("Content-Length")
    if (length === null) return Response.json({ error: "Content-Length required" }, { status: 411 })
    if (Number(length) > maxBytes) {
      return Response.json({ error: "Maximum file size is 20 MiB" }, { status: 413 })
    }

    const body = await request.arrayBuffer()
    const isJson = key.endsWith(".json")
    const header = new Uint8Array(body, 0, Math.min(body.byteLength, 1024))
    const hasExpectedFormat = isJson
      ? new TextDecoder().decode(header).trimStart().startsWith("[")
      : header[0] === 0x50 && header[1] === 0x4B && header[2] === 3 && header[3] === 4
    if (body.byteLength !== Number(length) || !hasExpectedFormat) {
      return Response.json({ error: "File format or size does not match" }, { status: 422 })
    }

    try {
      await env.WEEKLY_INBOX.put(key, body)
    } catch {
      return Response.json({ error: "Storage unavailable, retry upload" }, { status: 503 })
    }
    return Response.json({ key, bytes: body.byteLength, status: "received" }, { status: 201 })
  },
}
