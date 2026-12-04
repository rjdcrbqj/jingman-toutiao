import { createHash, randomBytes } from "node:crypto"
import { once } from "node:events"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { createDriveArchive, driveScope, requestDriveToken, saveDriveGrant } from "./google-drive.mjs"

async function authorize(client) {
  const verifier = randomBytes(48).toString("base64url")
  const state = randomBytes(32).toString("base64url")
  const callback = createServer()
  const port = Number(process.env.GOOGLE_OAUTH_PORT ?? 8765)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid GOOGLE_OAUTH_PORT")
  callback.listen(port, "127.0.0.1")
  await once(callback, "listening")
  const redirectUri = `http://127.0.0.1:${callback.address().port}`
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: driveScope,
    access_type: "offline",
    prompt: "consent",
    login_hint: "zhangxiao00652@gmail.com",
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
      console.log("Open this URL in your browser to authorize Google Drive:")
      console.log(url.href)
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
  const token = await authorize(client)
  if (!token.refresh_token) throw new Error("Google did not grant offline access. Run drive-login.mjs again.")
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
