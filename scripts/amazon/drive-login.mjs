import { spawnSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { createDriveArchive, driveScope, requestDriveToken, saveDriveGrant } from "./google-drive.mjs"

async function authorize(client, browser) {
  const verifier = randomBytes(48).toString("base64url")
  const state = randomBytes(32).toString("base64url")
  const callback = createServer()
  callback.listen(0, "127.0.0.1")
  await once(callback, "listening")
  const redirectUri = `http://127.0.0.1:${callback.address().port}`
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: driveScope,
    access_type: "offline",
    prompt: "consent select_account",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    state,
  }).toString()

  let timer
  try {
    const code = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Google authorization timed out")), 300000)
      callback.on("request", (req, res) => {
        const result = new URL(req.url, redirectUri)
        const receivedCode = result.searchParams.get("code")
        if (result.pathname !== "/" || result.searchParams.get("state") !== state) {
          res.writeHead(400).end("This request did not match the authorization session.")
          return
        }
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" })
          .end(receivedCode ? "Google authorization received. Return to the script window to see the connection result." : "Google authorization was cancelled.")
        if (receivedCode) resolve(receivedCode)
        else reject(new Error("Google authorization was cancelled or declined"))
      })
      const opened = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "if ($env:JINGMAN_DRIVE_BROWSER) { Start-Process -FilePath $env:JINGMAN_DRIVE_BROWSER -ArgumentList $env:JINGMAN_DRIVE_LOGIN_URL } else { Start-Process $env:JINGMAN_DRIVE_LOGIN_URL }"], {
        env: { ...process.env, JINGMAN_DRIVE_LOGIN_URL: url.href, JINGMAN_DRIVE_BROWSER: browser ?? "" },
        windowsHide: true,
        stdio: "ignore",
        timeout: 15000,
      })
      if (opened.status !== 0) {
        reject(new Error("Unable to open the system browser"))
        return
      }
      console.log("Choose your Google account and complete authorization in your browser.")
    })
    return await requestDriveToken(client, {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    })
  } finally {
    clearTimeout(timer)
    callback.close()
  }
}

async function main() {
  let path = process.argv[3]
  if (!path) {
    const input = createInterface({ input: process.stdin, output: process.stdout })
    try {
      path = await input.question("Path of the Desktop OAuth client JSON file from Google Cloud: ")
    } finally {
      input.close()
    }
  }
  if (!path.trim()) throw new Error("Choose a Desktop OAuth client JSON file from Google Cloud")
  const config = JSON.parse(readFileSync(process.argv[2], "utf8"))
  const credentials = readFileSync(path.trim().replace(/^"|"$/g, ""), "utf8")
  let raw
  try {
    raw = JSON.parse(credentials)
  } catch {
    throw new Error("The selected OAuth client file is not valid JSON")
  }
  const client = raw.installed
  if (!client?.client_id?.endsWith(".apps.googleusercontent.com") || typeof client.client_secret !== "string") {
    throw new Error("Use Google Cloud credentials for an OAuth client of type Desktop app")
  }
  const token = await authorize(client, config.chrome)
  if (!token.refresh_token) throw new Error("Google did not grant offline access. Run Google-Drive-Login.cmd again.")
  if (token.scope && !token.scope.split(" ").includes(driveScope)) throw new Error("Google Drive permission was not granted")
  const archive = await createDriveArchive(token.access_token)
  saveDriveGrant(config.directory, {
    client_id: client.client_id,
    client_secret: client.client_secret,
    refresh_token: token.refresh_token,
  })
  console.log(`Google Drive connected. Archive folder: https://drive.google.com/drive/folders/${encodeURIComponent(archive.root)}`)
}

try {
  await main()
} catch (error) {
  console.error(`Google Drive connection failed: ${error.message}`)
  process.exitCode = 1
}
