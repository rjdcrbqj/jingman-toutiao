import { afterEach, expect, it, vi } from "vitest"
import { authorizeDrive, listProfitRecords, readProfitRecord, saveProfitRecord } from "../shared/profit-drive"

afterEach(() => vi.unstubAllGlobals())

it("saves private app data and lists history by calculator mode", async () => {
  const initTokenClient = vi.fn(({ scope, callback }) => ({
    requestAccessToken: () => callback({ access_token: "test-token", expires_in: 3600, scope }),
  }))
  const request = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ id: "record-id" }))
  vi.stubGlobal("fetch", request)
  await authorizeDrive({ initTokenClient }, "test-client")
  const record = { version: 1, mode: "FBA", values: { price: "30", exchange: "7.01" } }
  await saveProfitRecord("FBA", "商品 A", record)
  await listProfitRecords("FBM", "next-token")
  await readProfitRecord("record-id")

  const [[upload, sent], [list], [read]] = request.mock.calls
  expect(initTokenClient.mock.calls[0][0].scope).toBe("https://www.googleapis.com/auth/drive.appdata")
  expect(new URL(upload).searchParams.get("uploadType")).toBe("multipart")
  expect(new Headers(sent.headers).get("Authorization")).toBe("Bearer test-token")
  expect(sent.body).toContain(JSON.stringify({ parents: ["appDataFolder"] }).slice(1, -1))
  expect(sent.body).toContain(JSON.stringify(record))
  expect(new URL(list).searchParams.get("spaces")).toBe("appDataFolder")
  expect(new URL(list).searchParams.get("q")).toContain("value='FBM'")
  expect(new URL(list).searchParams.get("pageToken")).toBe("next-token")
  expect(read).toBe("https://www.googleapis.com/drive/v3/files/record-id?alt=media")
})
