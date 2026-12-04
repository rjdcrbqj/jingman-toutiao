import { Buffer } from "node:buffer"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const driveScope = "https://www.googleapis.com/auth/drive.file"
const api = "https://www.googleapis.com"
const fileMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
const folderMime = "application/vnd.google-apps.folder"
const archiveTitle = "京漫头条亚马逊每日榜单"
const appProperties = { archive: "jingman-amazon-daily" }
const grantPath = directory => join(directory, "google-drive-auth.dpapi")

function windowsProtect(command, value) {
  const script = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$data=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())",
    "$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser",
    `$output=[Security.Cryptography.ProtectedData]::${command}($data,$null,$scope)`,
    "[Console]::Out.Write([Convert]::ToBase64String($output))",
  ].join(";")
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    input: value,
    encoding: "utf8",
    timeout: 20000,
    windowsHide: true,
  })
  if (result.status !== 0 || !result.stdout?.trim()) {
    throw new Error("Google Drive authorization storage unavailable under this Windows account. Run the Google Drive authorization script again.")
  }
  return result.stdout.trim()
}

export function saveDriveGrant(directory, grant) {
  const sealed = windowsProtect("Protect", Buffer.from(JSON.stringify(grant)).toString("base64"))
  mkdirSync(directory, { recursive: true })
  const path = grantPath(directory)
  writeFileSync(`${path}.tmp`, sealed)
  renameSync(`${path}.tmp`, path)
}

export function hasDriveGrant(directory) {
  return existsSync(grantPath(directory))
}

function readDriveGrant(directory) {
  if (!hasDriveGrant(directory)) throw new Error("Run the Google Drive authorization script to authorize direct uploads")
  const sealed = readFileSync(grantPath(directory), "utf8")
  return JSON.parse(Buffer.from(windowsProtect("Unprotect", sealed), "base64").toString("utf8"))
}

export async function requestDriveToken(client, parameters, request = fetch) {
  const body = new URLSearchParams({ client_id: client.client_id, client_secret: client.client_secret, ...parameters })
  const response = await request("https://oauth2.googleapis.com/token", {
    method: "POST",
    body,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  })
  const token = await response.json().catch(() => ({}))
  if (token.error === "invalid_grant") throw new Error("Google Drive authorization expired or was revoked. Run the Google Drive authorization script again.")
  if (!response.ok || !token.access_token) throw new Error(`Google OAuth token request failed (HTTP ${response.status})`)
  return token
}

export async function openDriveArchive(directory) {
  const grant = readDriveGrant(directory)
  const token = await requestDriveToken(grant, { grant_type: "refresh_token", refresh_token: grant.refresh_token })
  if (token.refresh_token && token.refresh_token !== grant.refresh_token) {
    saveDriveGrant(directory, { ...grant, refresh_token: token.refresh_token })
  }
  return createDriveArchive(token.access_token)
}

const driveLiteral = value => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`

export async function createDriveArchive(accessToken, request = fetch) {
  async function call(address, method = "GET", detail = {}, resumable = false) {
    const use = new URL(address, api)
    if (use.origin !== api) throw new Error("Unexpected Google Drive upload endpoint")
    const response = await request(use, {
      ...detail,
      method,
      redirect: resumable ? "manual" : "error",
      signal: AbortSignal.timeout(120000),
      headers: { ...detail.headers, Authorization: `Bearer ${accessToken}` },
    })
    if (!response.ok && !(resumable && response.status === 308)) throw new Error(`Google Drive API ${method} failed (HTTP ${response.status})`)
    return response
  }

  async function find(parent, name, mime) {
    const query = [
      "trashed = false",
      `${driveLiteral(parent)} in parents`,
      `name = ${driveLiteral(name)}`,
      `mimeType = ${driveLiteral(mime)}`,
      "appProperties has { key='archive' and value='jingman-amazon-daily' }",
    ].join(" and ")
    const params = new URLSearchParams({ q: query, fields: "files(id,md5Checksum)", orderBy: "createdTime", pageSize: "20" })
    const result = await (await call(`/drive/v3/files?${params}`)).json()
    return result.files?.[0]
  }

  async function folder(parent, name) {
    const existing = await find(parent, name, folderMime)
    if (existing) return existing.id
    const response = await call("/drive/v3/files?fields=id", "POST", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: folderMime, parents: [parent], appProperties }),
    })
    const { id } = await response.json()
    if (!id) throw new Error("Google Drive did not return a folder ID")
    return id
  }

  async function verifiedFile(id, name, parent, checksum, bytes) {
    const fields = "id,name,parents,md5Checksum,size,webViewLink"
    const data = await (await call(`/drive/v3/files/${encodeURIComponent(id)}?fields=${fields}`)).json()
    if (data.id !== id || data.name !== name || !data.parents?.includes(parent)
      || data.md5Checksum !== checksum || Number(data.size) !== bytes) {
      throw new Error("Google Drive file metadata did not confirm the archived workbook")
    }
    return { name, id, folder: parent, md5: checksum, size: bytes, url: data.webViewLink }
  }

  const root = await folder("root", archiveTitle)
  const dates = new Map()
  return {
    root,
    async put(day, name, content) {
      if (!dates.has(day)) dates.set(day, await folder(root, day))
      const parent = dates.get(day)
      const checksum = createHash("md5").update(content).digest("hex")
      const existing = await find(parent, name, fileMime)
      if (existing?.md5Checksum === checksum) return verifiedFile(existing.id, name, parent, checksum, content.length)
      const endpoint = `/upload/drive/v3/files${existing ? `/${encodeURIComponent(existing.id)}` : ""}`
      const pending = await call(`${endpoint}?uploadType=resumable&fields=id,md5Checksum`, existing ? "PATCH" : "POST", {
        headers: {
          "Content-Type": "application/json",
          "X-Upload-Content-Type": fileMime,
          "X-Upload-Content-Length": String(content.length),
        },
        body: JSON.stringify(existing ? {} : { name, mimeType: fileMime, parents: [parent], appProperties }),
      })
      const session = pending.headers.get("location")
      if (!session) throw new Error("Google Drive did not return an upload session")
      let uploaded
      let offset = 0
      let stalled = 0
      const chunkSize = 2 * 1024 * 1024
      while (offset < content.length) {
        const end = Math.min(offset + chunkSize, content.length)
        const chunk = content.subarray(offset, end)
        let response
        try {
          response = await call(session, "PUT", {
            headers: {
              "Content-Type": fileMime,
              "Content-Length": String(chunk.length),
              "Content-Range": `bytes ${offset}-${end - 1}/${content.length}`,
            },
            body: chunk,
          }, true)
        } catch {
          response = await call(session, "PUT", {
            headers: { "Content-Length": "0", "Content-Range": `bytes */${content.length}` },
          }, true)
        }
        if (response.status !== 308) {
          uploaded = await response.json()
          break
        }
        const range = response.headers.get("Range")?.match(/^bytes=0-(\d+)$/)
        const next = range ? Number(range[1]) + 1 : 0
        if (next > end || next >= content.length) throw new Error("Invalid Google Drive resumable offset")
        stalled = next > offset ? 0 : stalled + 1
        if (stalled >= 3) throw new Error("Google Drive upload made no progress")
        offset = next
      }
      if (!uploaded?.id || uploaded.md5Checksum !== checksum) throw new Error("Google Drive checksum did not confirm the uploaded workbook")
      return verifiedFile(uploaded.id, name, parent, checksum, content.length)
    },
  }
}
