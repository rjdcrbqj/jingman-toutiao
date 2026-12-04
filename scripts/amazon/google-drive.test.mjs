import assert from "node:assert/strict"
import { Buffer } from "node:buffer"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import process from "node:process"
// eslint-disable-next-line test/no-import-node-test
import { test } from "node:test"
import { createDriveArchive, openDriveArchive, saveDriveGrant } from "./google-drive.mjs"

test("Drive stores original bytes, skips unchanged content, and updates the same app-created file", async () => {
  const files = []
  const uploads = []
  let active
  const result = data => new Response(JSON.stringify(data))
  const request = async (address, options) => {
    const url = new URL(address)
    assert.equal(url.origin, "https://www.googleapis.com")
    if (url.pathname === "/drive/v3/files" && options.method === "GET") {
      const query = url.searchParams.get("q")
      assert.match(query, /appProperties/)
      const name = /name = '([^']+)'/.exec(query)[1]
      const parent = /'([^']+)' in parents/.exec(query)[1]
      return result({ files: files.filter(item => item.name === name && item.parents.includes(parent)) })
    }
    if (url.pathname === "/drive/v3/files") {
      const item = { ...JSON.parse(options.body), id: `folder-${files.length}` }
      files.push(item)
      return result(item)
    }
    if (url.pathname === "/drive/v3/files/original" && options.method === "GET") {
      return result(files.find(item => item.id === "original"))
    }
    assert.equal(url.searchParams.get("uploadType"), "resumable")
    if (options.method === "PUT") {
      const hash = createHash("md5").update(options.body).digest("hex")
      active.md5Checksum = hash
      active.size = String(options.body.length)
      uploads.push(Buffer.from(options.body).toString())
      return result({ id: active.id, md5Checksum: hash })
    }
    if (options.method === "POST") {
      active = { ...JSON.parse(options.body), id: "original" }
      files.push(active)
    } else {
      assert.equal(options.method, "PATCH")
      assert.match(url.pathname, /\/original$/)
    }
    return new Response(null, { headers: { Location: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=fake" } })
  }
  const archive = await createDriveArchive("test-token", request)
  const put = content => archive.put("2026-11-19", "畅销榜.xlsx", Buffer.from(content))
  assert.equal((await put("first")).size, 5)
  await put("first")
  await put("second")
  assert.deepEqual(uploads, ["first", "second"])
  assert.equal(files.filter(f => f.name === "2026-11-19").length, 1)
  assert.equal(files.filter(f => f.name === "畅销榜.xlsx").length, 1)
})

test("the Windows grant is encrypted and can refresh a token without a browser", { skip: process.platform !== "win32" }, async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "jingman-drive-credentials-"))
  const refresh = "unit-test-only-refresh-credential"
  const originalFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = originalFetch
    rmSync(directory, { recursive: true, force: true })
  })
  saveDriveGrant(directory, { client_id: "fixture", client_secret: "fixture-value", refresh_token: refresh })
  const stored = readFileSync(join(directory, "google-drive-auth.dpapi"), "utf8")
  assert.ok(!stored.includes(refresh))
  globalThis.fetch = async (address, request) => {
    const url = new URL(address)
    if (url.hostname === "oauth2.googleapis.com") {
      assert.equal(request.body.get("grant_type"), "refresh_token")
      assert.equal(request.body.get("refresh_token"), refresh)
      return Response.json({ access_token: "fixture-access" })
    }
    assert.equal(request.headers.Authorization, "Bearer fixture-access")
    return Response.json({ files: [{ id: "owned-folder" }] })
  }
  assert.equal((await openDriveArchive(directory)).root, "owned-folder")
})
