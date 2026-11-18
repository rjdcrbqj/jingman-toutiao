const scope = "https://www.googleapis.com/auth/drive.appdata"
const files = "https://www.googleapis.com/drive/v3/files"

interface TokenResponse {
  access_token?: string
  expires_in?: number
  scope?: string
}

export interface GoogleOAuth {
  initTokenClient: (options: {
    client_id: string
    scope: string
    include_granted_scopes: boolean
    callback: (response: TokenResponse) => void
    error_callback: () => void
  }) => { requestAccessToken: (options: { prompt: string }) => void }
}

let authorization: { token: string, expiresAt: number } | undefined

export function authorizeDrive(oauth: GoogleOAuth, clientId: string) {
  return new Promise<void>((resolve, reject) => {
    oauth.initTokenClient({
      client_id: clientId,
      scope,
      include_granted_scopes: false,
      callback: (response) => {
        const { access_token: token, expires_in: ttl } = response
        if (!token || !ttl || !response.scope?.split(/\s+/).includes(scope)) {
          reject(new Error("未获得 Google Drive 历史记录权限"))
          return
        }
        authorization = { token, expiresAt: Date.now() + ttl * 1000 }
        resolve()
      },
      error_callback: () => reject(new Error("Google 授权未完成，请重试")),
    }).requestAccessToken({ prompt: "select_account" })
  })
}

async function driveRequest<T>(url: string, body?: string, contentType?: string): Promise<T> {
  if (!authorization || Date.now() >= authorization.expiresAt) throw new Error("请先授权 Google Drive")
  const headers = new Headers({ Authorization: `Bearer ${authorization.token}` })
  if (contentType) headers.set("Content-Type", contentType)
  const response = await fetch(url, { method: body ? "POST" : "GET", headers, body, signal: AbortSignal.timeout(15000) })
  if (response.status === 401) throw new Error("Google Drive 授权已过期，请重新授权")
  if (!response.ok) throw new Error("Google Drive 暂时无法读写，请稍后重试")
  return await response.json() as T
}

export interface ProfitDriveEntry {
  id: string
  name: string
  createdTime: string
}

export async function listProfitRecords(mode: "FBA" | "FBM", pageToken?: string) {
  const query = new URLSearchParams({
    spaces: "appDataFolder",
    q: `mimeType = 'application/json' and appProperties has { key='jingmanProfit' and value='${mode}' }`,
    fields: "nextPageToken,files(id,name,createdTime)",
    orderBy: "createdTime desc",
    pageSize: "30",
  })
  if (pageToken) query.set("pageToken", pageToken)
  return driveRequest<{ files?: ProfitDriveEntry[], nextPageToken?: string }>(`${files}?${query}`)
}

export function saveProfitRecord(mode: "FBA" | "FBM", name: string, record: unknown) {
  const boundary = `jingman-${crypto.randomUUID()}`
  const metadata = { name, mimeType: "application/json", parents: ["appDataFolder"], appProperties: { jingmanProfit: mode } }
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: application/json",
    "",
    JSON.stringify(record),
    `--${boundary}--`,
    "",
  ].join("\r\n")
  return driveRequest("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", body, `multipart/related; boundary=${boundary}`)
}

export function readProfitRecord(id: string) {
  return driveRequest<unknown>(`${files}/${encodeURIComponent(id)}?alt=media`)
}
