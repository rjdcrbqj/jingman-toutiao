import { describe, expect, it } from "vitest"
import type { AccountPreferences, HistorySnapshot, PreferencesSnapshot, ReadingInput } from "../shared/account"
import { AccountClientController, AccountRequestError, ColumnRestoration, clearLegacyAccountStorage, createAccountRequest, readGuestPreferences, rebasePreferenceIntent, saveGuestPreferences } from "../shared/account-client-state"
import type { AccountRequest, AccountSession } from "../shared/account-client-state"
import { emptyLayout } from "../shared/portal-layout"

const guest: AccountPreferences = { focus: ["nowcoder"], theme: "dark", column: "tech" }
const defaults: AccountPreferences = { focus: [], theme: "auto", column: "hottest" }
const session = (id: string): AccountSession => ({ account: { id, createdAt: 1 }, identities: [{ provider: "phone", label: "138****0000" }] })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { resolve, promise }
}
function harness(preferences: AccountPreferences = defaults) {
  let user: AccountSession | null = session("A")
  let cloud: PreferencesSnapshot = { version: 0, preferences: structuredClone(preferences) }
  let history: HistorySnapshot = { historyVersion: 0, entries: [] }
  const requests: { path: string, method?: string, body?: unknown, signal?: AbortSignal }[] = []
  let intercept: ((path: string, options: NonNullable<Parameters<AccountRequest>[1]>) => Promise<unknown> | undefined) | undefined
  const request: AccountRequest = async <T>(path: string, options: NonNullable<Parameters<AccountRequest>[1]> = {}) => {
    requests.push({ path, ...options })
    const result = intercept?.(path, options)
    if (result) return await result as T
    if (path === "/config") return { enabled: true, methods: { phone: false, wechat: false } } as T
    if (path === "/session") {
      if (!user) throw new AccountRequestError(401)
      return structuredClone(user) as T
    }
    if (path === "/logout") {
      user = null
      return { ok: true } as T
    }
    if (path === "/preferences") {
      if (options.method === "PATCH") {
        const body = options.body as { version: number, patch: Partial<AccountPreferences> }
        if (body.version !== cloud.version) throw new AccountRequestError(409, { data: { snapshot: structuredClone(cloud) } })
        cloud = { version: cloud.version + 1, preferences: { ...cloud.preferences, ...body.patch } }
      }
      return structuredClone(cloud) as T
    }
    if (path === "/history/delete" && options.method === "POST") {
      const url = (options.body as { url?: string }).url
      history = { historyVersion: history.historyVersion + 1, entries: url ? history.entries.filter(e => e.url !== url) : [] }
      return { historyVersion: history.historyVersion } as T
    }
    if (path === "/history") {
      return structuredClone(history) as T
    }
    if (path === "/phone/verify") return { ok: true } as T
    throw new Error(`Unexpected endpoint: ${path}`)
  }
  const persisted: AccountPreferences[] = []
  let clears = 0
  const client = new AccountClientController({ request, guest, persistGuest: p => persisted.push(structuredClone(p)), clearAccountCache: () => {
    clears++
  } })
  return { client, requests, persisted, get clears() {
    return clears
  }, setUser: (value: AccountSession | null) => {
    user = value
  }, setCloud: (value: PreferencesSnapshot) => {
    cloud = value
  }, setHistory: (value: HistorySnapshot) => {
    history = structuredClone(value)
  }, intercept: (fn: typeof intercept) => {
    intercept = fn
  } }
}

describe("account client lifecycle", () => {
  it("loads cloud before any upload and never replaces existing cloud with device defaults", async () => {
    const h = harness({ focus: ["freebuf"], theme: "light", column: "world" })
    const wait = deferred<PreferencesSnapshot>()
    h.intercept((path, options) => path === "/preferences" && !options.method ? wait.promise : undefined)
    const loading = h.client.initialize()
    await Promise.resolve()
    await Promise.resolve()
    expect(h.requests.some(r => (r.body as { patch?: unknown })?.patch)).toBe(false)
    wait.resolve({ version: 7, preferences: { focus: ["freebuf"], theme: "light", column: "world" } })
    await loading
    expect(h.client.getSnapshot().preferences).toEqual({ focus: ["freebuf"], theme: "light", column: "world" })
    expect(h.persisted).toEqual([])
    expect(h.requests.filter(r => r.body)).toEqual([])
  })
  it("imports guest focus/theme only after explicit choice into a pristine account", async () => {
    const h = harness()
    await h.client.initialize()
    expect(h.client.getSnapshot().guestImportAvailable).toBe(true)
    expect(h.client.getSnapshot().preferences.focus).toEqual([])
    await h.client.importGuest()
    expect(h.client.getSnapshot().preferences).toEqual({ focus: ["nowcoder"], theme: "dark", column: "hottest" })
    expect(h.client.getSnapshot().guestImportAvailable).toBe(false)
    expect(h.persisted).toEqual([])
  })
  it("does not import over existing or concurrently changed cloud preferences", async () => {
    const h = harness()
    await h.client.initialize()
    h.setCloud({ version: 1, preferences: { focus: ["freebuf"], theme: "light", column: "world" } })
    await h.client.importGuest()
    expect(h.client.getSnapshot().preferences).toEqual({ focus: ["freebuf"], theme: "light", column: "world" })
    expect(h.requests.filter(r => (r.body as { patch?: unknown })?.patch)).toHaveLength(1)
  })
  it("rebases explicit focus additions/removals, retaining another device's added source", () => {
    const fresh: PreferencesSnapshot = { version: 4, preferences: { focus: ["nowcoder", "freebuf"], theme: "light", column: "world" } }
    expect(rebasePreferenceIntent({ focus: ["nowcoder"], theme: "dark", column: "tech" }, { focus: ["v2ex"] }, fresh)).toEqual({ focus: ["freebuf", "v2ex"] })
  })
  it("retains explicit focus reordering and another device's newly followed source", () => {
    const before: AccountPreferences = { ...defaults, focus: ["nowcoder", "chongbuluo-hot"] }
    const fresh: PreferencesSnapshot = { version: 2, preferences: { ...defaults, focus: ["nowcoder", "chongbuluo-hot", "ithome"] } }
    expect(rebasePreferenceIntent(before, { focus: ["chongbuluo-hot", "nowcoder"] }, fresh).focus).toEqual(["chongbuluo-hot", "nowcoder", "ithome"])
  })
  it("saves authenticated layouts across reload and restores guest layout on logout", async () => {
    const layout = { ...emptyLayout(), views: { hottest: ["chongbuluo-hot", "nowcoder"] as ("chongbuluo-hot" | "nowcoder")[] } }
    const h = harness()
    await h.client.initialize()
    await h.client.updatePreferences({ layout })
    await h.client.refreshSession()
    expect(h.client.getSnapshot().preferences.layout).toEqual(layout)
    expect(h.persisted).toEqual([])
    await h.client.logout()
    expect(h.client.getSnapshot().preferences.layout).toBeUndefined()
  })
  it("409 retries only explicit fields and combines two devices' separate focus additions", async () => {
    const h = harness({ focus: ["nowcoder"], theme: "auto", column: "hottest" })
    await h.client.initialize()
    h.setCloud({ version: 1, preferences: { focus: ["nowcoder", "freebuf"], theme: "light", column: "world" } })
    await h.client.updatePreferences({ focus: ["nowcoder", "v2ex"] })
    expect(h.client.getSnapshot().preferences).toEqual({ focus: ["nowcoder", "freebuf", "v2ex"], theme: "light", column: "world" })
    const writes = h.requests.filter(r => (r.body as { patch?: unknown })?.patch)
    expect(writes[1].body).toEqual({ version: 1, patch: { focus: ["nowcoder", "freebuf", "v2ex"] } })
  })
  it("keeps the remote twelfth module on conflict, warns, and still syncs unrelated edits", async () => {
    const common = Array.from({ length: 11 }, (_, i) => ({ id: `module-${i}`, name: `栏目${i}`, sources: ["aihot" as const] }))
    const before = { ...emptyLayout(), modules: common }
    const local = { ...before, modules: [...common, { id: "module-local", name: "本机新增", sources: ["aihot" as const] }] }
    const remote = { ...before, modules: [...common, { id: "module-remote", name: "其他设备新增", sources: ["amz123" as const] }] }
    const h = harness({ ...defaults, layout: before })
    await h.client.initialize()
    h.setCloud({ version: 1, preferences: { ...defaults, layout: remote } })
    await h.client.updatePreferences({ layout: local, theme: "dark" })
    expect(h.client.getSnapshot().preferences).toEqual({ ...defaults, layout: remote, theme: "dark" })
    expect(h.client.getSnapshot().syncStatus).toBe("synced")
    expect(h.client.getSnapshot().layoutWarning).toContain("未保存")
    const writes = h.requests.filter(r => r.method === "PATCH")
    expect(writes).toHaveLength(2)
    expect(writes[1].body).toEqual({ version: 1, patch: { theme: "dark" } })
    await h.client.updatePreferences({ layout: { ...remote, modules: common } })
    expect(h.client.getSnapshot().layoutWarning).toBeUndefined()
    expect(h.client.getSnapshot().preferences.layout?.modules).toHaveLength(11)
    expect(h.persisted).toEqual([])
  })
  it("settles layout-only capacity conflicts without a destructive retry or stale warning after logout", async () => {
    const modules = Array.from({ length: 11 }, (_, i) => ({ id: `module-${i}`, name: `栏目${i}`, sources: ["aihot" as const] }))
    const before = { ...emptyLayout(), modules }
    const h = harness({ ...defaults, layout: before })
    await h.client.initialize()
    const remote = { ...before, modules: [...modules, { id: "module-remote", name: "远端", sources: ["amz123" as const] }] }
    h.setCloud({ version: 1, preferences: { ...defaults, layout: remote } })
    await h.client.updatePreferences({ layout: { ...before, modules: [...modules, { id: "module-local", name: "本机", sources: ["aihot"] }] } })
    expect(h.requests.filter(r => r.method === "PATCH")).toHaveLength(1)
    expect(h.client.getSnapshot().preferences.layout).toEqual(remote)
    expect(h.client.getSnapshot().syncStatus).toBe("synced")
    expect(h.client.getSnapshot().layoutWarning).toContain("未保存")
    await h.client.logout()
    expect(h.client.getSnapshot().layoutWarning).toBeUndefined()
  })
  it("keeps displayed data and explicit pending changes after network failure, then retries", async () => {
    const h = harness({ focus: ["nowcoder"], theme: "auto", column: "hottest" })
    await h.client.initialize()
    h.intercept((path, o) => path === "/preferences" && o.method === "PATCH" ? Promise.reject(new Error("offline")) : undefined)
    await h.client.updatePreferences({ theme: "dark" })
    expect(h.client.getSnapshot().syncStatus).toBe("pending")
    expect(h.client.getSnapshot().preferences.theme).toBe("dark")
    h.intercept(undefined)
    await h.client.retry()
    expect(h.client.getSnapshot().syncStatus).toBe("synced")
    expect(h.client.getSnapshot().preferences.theme).toBe("dark")
  })
  it("retains newer edits queued during a slow preference write", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<PreferencesSnapshot>()
    h.intercept((path, o) => path === "/preferences" && o.method === "PATCH" ? wait.promise : undefined)
    const first = h.client.updatePreferences({ theme: "dark" })
    void h.client.updatePreferences({ column: "tech" })
    h.intercept(undefined)
    h.setCloud({ version: 1, preferences: { ...defaults, theme: "dark" } })
    wait.resolve({ version: 1, preferences: { ...defaults, theme: "dark" } })
    await first
    expect(h.client.getSnapshot().preferences).toEqual({ focus: [], theme: "dark", column: "tech" })
    expect(h.client.getSnapshot().syncStatus).toBe("synced")
  })
  it("increments generation, aborts logout-era requests, and drops their late responses", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<PreferencesSnapshot>()
    h.intercept((path, o) => path === "/preferences" && o.method === "PATCH" ? wait.promise : undefined)
    const write = h.client.updatePreferences({ focus: ["freebuf"] })
    const signal = h.requests.at(-1)?.signal
    const generation = h.client.getSnapshot().generation
    await h.client.logout()
    wait.resolve({ version: 8, preferences: { focus: ["freebuf"], theme: "light", column: "world" } })
    await write
    expect(signal?.aborted).toBe(true)
    expect(h.client.getSnapshot().generation).toBeGreaterThan(generation)
    expect(h.client.getSnapshot().status).toBe("guest")
    expect(h.client.getSnapshot().preferences).toEqual(guest)
    expect(h.persisted).toEqual([])
  })
  it("clears A history before B loads and never offers A data as a guest import", async () => {
    const h = harness({ focus: ["freebuf"], theme: "light", column: "world" })
    await h.client.initialize()
    await h.client.logout()
    h.setUser(session("B"))
    h.setCloud({ version: 0, preferences: defaults })
    await h.client.refreshSession()
    expect(h.client.getSnapshot().user?.account.id).toBe("B")
    expect(h.client.getSnapshot().history.entries).toEqual([])
    await h.client.importGuest()
    expect(h.client.getSnapshot().preferences.focus).toEqual(["nowcoder"])
    expect(h.clears).toBeGreaterThan(0)
  })
  it("keeps a valid seeded session usable when both login providers are unavailable", async () => {
    const h = harness()
    await h.client.initialize()
    expect(h.client.getSnapshot().status).toBe("authenticated")
    expect(h.client.getSnapshot().config?.methods).toEqual({ phone: false, wechat: false })
    await h.client.logout()
    expect(h.requests.some(r => r.path === "/logout")).toBe(true)
  })
  it("preserves displayed cloud preferences when a refresh fails", async () => {
    const h = harness({ focus: ["freebuf"], theme: "light", column: "world" })
    await h.client.initialize()
    h.intercept(path => path === "/session" ? Promise.reject(new Error("offline")) : undefined)
    await h.client.refreshSession()
    expect(h.client.getSnapshot().status).toBe("error")
    expect(h.client.getSnapshot().preferences.focus).toEqual(["freebuf"])
    expect(h.client.getSnapshot().user?.account.id).toBe("A")
  })
  it("does not report logout success if server revocation failed, and retries revocation", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept(path => path === "/logout" ? Promise.reject(new Error("offline")) : undefined)
    await h.client.logout()
    expect(h.client.getSnapshot().status).toBe("error")
    expect(h.client.getSnapshot().user).toBe(null)
    h.intercept(undefined)
    await h.client.retry()
    expect(h.client.getSnapshot().status).toBe("guest")
    expect(h.requests.filter(r => r.path === "/logout")).toHaveLength(2)
  })
  it("401 expires the account without discarding separate guest settings", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept((path, o) => path === "/preferences" && o.method ? Promise.reject(new AccountRequestError(401)) : undefined)
    await h.client.updatePreferences({ theme: "light" })
    expect(h.client.getSnapshot().status).toBe("guest")
    expect(h.client.getSnapshot().preferences).toEqual(guest)
  })
  it("refreshes stale history on 409 without replaying a deleted click", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept((path, o) => path === "/history" && o.method === "POST" ? Promise.reject(new AccountRequestError(409, { data: { snapshot: { historyVersion: 1, entries: [] } } })) : undefined)
    await h.client.recordReading({ sourceId: "nowcoder", title: "Read", url: "https://example.com/a" })
    await h.client.retry()
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 1, entries: [] })
    expect(h.requests.filter(r => r.path === "/history" && (r.body as { requestId?: string })?.requestId)).toHaveLength(1)
  })
  it("does not replace successful history deletion with a late pre-delete GET", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<HistorySnapshot>()
    let reads = 0
    h.intercept((path, o) => path === "/history" && !o.method && ++reads === 1 ? wait.promise : undefined)
    const read = h.client.loadHistory()
    await h.client.deleteHistory()
    wait.resolve({ historyVersion: 0, entries: [{ requestId: "old-click", sourceId: "nowcoder", title: "deleted", url: "https://example.com/a", viewedAt: 10 }] })
    await read
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 1, entries: [] })
  })
  it("uses the authoritative deletion list after another device deleted a different URL", async () => {
    const h = harness()
    const a = { requestId: "click-a-id", sourceId: "nowcoder" as const, title: "A", url: "https://example.com/a", viewedAt: 2 }
    const b = { requestId: "click-b-id", sourceId: "nowcoder" as const, title: "B", url: "https://example.com/b", viewedAt: 1 }
    h.setHistory({ historyVersion: 0, entries: [a, b] })
    await h.client.initialize()
    // Another device deletes A; this device still displays its earlier A/B snapshot.
    h.setHistory({ historyVersion: 1, entries: [b] })
    expect(await h.client.deleteHistory(b.url)).toBe(true)
    const afterDelete = structuredClone(h.client.getSnapshot().history)
    await h.client.loadHistory()
    expect({ afterDelete, afterLoad: h.client.getSnapshot().history }).toEqual({
      afterDelete: { historyVersion: 2, entries: [] },
      afterLoad: { historyVersion: 2, entries: [] },
    })
  })
  it("confirms overlapping single deletions without retaining either deleted URL", async () => {
    const h = harness()
    const a = { requestId: "click-a-id", sourceId: "nowcoder" as const, title: "A", url: "https://example.com/a", viewedAt: 3 }
    const b = { requestId: "click-b-id", sourceId: "nowcoder" as const, title: "B", url: "https://example.com/b", viewedAt: 2 }
    const c = { requestId: "click-c-id", sourceId: "nowcoder" as const, title: "C", url: "https://example.com/c", viewedAt: 1 }
    h.setHistory({ historyVersion: 0, entries: [a, b, c] })
    await h.client.initialize()
    const firstAck = deferred<{ historyVersion: number }>()
    const firstStarted = deferred<void>()
    h.intercept((path, options) => {
      if (path === "/history/delete" && (options.body as { url: string }).url === a.url) {
        h.setHistory({ historyVersion: 1, entries: [b, c] })
        firstStarted.resolve()
        return firstAck.promise
      }
    })
    const first = h.client.deleteHistory(a.url)
    await firstStarted.promise
    const second = h.client.deleteHistory(b.url)
    await Promise.resolve()
    firstAck.resolve({ historyVersion: 1 })
    const outcomes = await Promise.all([first, second])
    const afterDelete = structuredClone(h.client.getSnapshot().history)
    await h.client.loadHistory()
    expect({ outcomes, afterDelete, afterLoad: h.client.getSnapshot().history }).toEqual({
      outcomes: [true, true],
      afterDelete: { historyVersion: 2, entries: [c] },
      afterLoad: { historyVersion: 2, entries: [c] },
    })
  })
  it("keeps the old display version if deletion succeeds but authoritative refresh fails", async () => {
    const h = harness()
    const a = { requestId: "click-a-id", sourceId: "nowcoder" as const, title: "A", url: "https://example.com/a", viewedAt: 2 }
    const b = { requestId: "click-b-id", sourceId: "nowcoder" as const, title: "B", url: "https://example.com/b", viewedAt: 1 }
    h.setHistory({ historyVersion: 0, entries: [a, b] })
    await h.client.initialize()
    h.intercept((path, options) => path === "/history" && !options.method ? Promise.reject(new Error("offline refresh")) : undefined)
    expect(await h.client.deleteHistory(a.url)).toBe(false)
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 0, entries: [a, b] })
    expect(h.client.getSnapshot().historyStatus).toBe("error")
    h.intercept(undefined)
    await h.client.loadHistory()
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 1, entries: [b] })
  })
  it("does not block B behind A's deletion queue or execute A's queued deletion as B", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<{ historyVersion: number }>()
    const started = deferred<void>()
    h.intercept((path) => {
      if (path === "/history/delete") {
        started.resolve()
        return wait.promise
      }
    })
    const old = h.client.deleteHistory("https://example.com/a-only")
    await started.promise
    const queued = h.client.deleteHistory("https://example.com/a-queued")
    await h.client.logout()
    h.intercept(undefined)
    h.setUser(session("B"))
    await h.client.refreshSession()
    expect(await h.client.deleteHistory("https://example.com/b-only")).toBe(true)
    wait.resolve({ historyVersion: 9 })
    expect(await Promise.all([old, queued])).toEqual([false, false])
    expect(h.requests.filter(r => r.path === "/history/delete").map(r => r.body)).toEqual([
      { url: "https://example.com/a-only" },
      { url: "https://example.com/b-only" },
    ])
    expect(h.client.getSnapshot().user?.account.id).toBe("B")
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 1, entries: [] })
  })
  it("preserves a newer confirmed click when the post-delete snapshot arrives late", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<HistorySnapshot>()
    const started = deferred<void>()
    const entry = { requestId: "new-click-id", sourceId: "nowcoder" as const, title: "new click", url: "https://example.com/new", viewedAt: 1 }
    let reads = 0
    h.intercept((path, options) => {
      if (path === "/history" && !options.method && ++reads === 1) {
        started.resolve()
        return wait.promise
      }
      if (path === "/history" && options.method === "POST") return Promise.resolve({ historyVersion: 1, entries: [entry] })
    })
    const deletion = h.client.deleteHistory()
    await started.promise
    await h.client.loadHistory()
    await h.client.recordReading({ sourceId: "nowcoder", title: "new click", url: entry.url })
    wait.resolve({ historyVersion: 1, entries: [] })
    expect(await deletion).toBe(true)
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 1, entries: [entry] })
  })
  it.each(["new", "deleted"])("preserves an earlier-started %s click confirmed after the deletion GET captured its list", async (target) => {
    const h = harness()
    await h.client.initialize()
    const deletionAck = deferred<{ historyVersion: number }>()
    const deletionCommitted = deferred<void>()
    const readingStarted = deferred<ReadingInput>()
    const readingAck = deferred<HistorySnapshot>()
    const authoritativeStarted = deferred<HistorySnapshot>()
    const authoritativeAck = deferred<HistorySnapshot>()
    let server: HistorySnapshot = { historyVersion: 0, entries: [] }
    let captureAuthoritative = false
    h.intercept((path, options) => {
      if (path === "/history/delete") {
        server = { historyVersion: 1, entries: [] }
        h.setHistory(server)
        deletionCommitted.resolve()
        return deletionAck.promise
      }
      if (path === "/history" && options.method === "POST") {
        const input = options.body as ReadingInput
        readingStarted.resolve(input)
        // The fake server enforces the real deletion generation before accepting a click.
        if (input.historyVersion !== server.historyVersion) return Promise.reject(new AccountRequestError(409, { data: { snapshot: server } }))
        return readingAck.promise
      }
      if (path === "/history" && !options.method && captureAuthoritative) {
        authoritativeStarted.resolve(structuredClone(server))
        return authoritativeAck.promise
      }
    })
    const deletion = h.client.deleteHistory("https://example.com/deleted")
    await deletionCommitted.promise
    // A real ordinary GET supplies version 1 before this click begins; no v0 POST is accepted.
    await h.client.loadHistory()
    const reading = h.client.recordReading({ sourceId: "nowcoder", title: "confirmed click", url: `https://example.com/${target}` })
    const input = await readingStarted.promise
    expect(input.historyVersion).toBe(1)
    captureAuthoritative = true
    deletionAck.resolve({ historyVersion: 1 })
    const captured = await authoritativeStarted.promise
    expect(captured).toEqual({ historyVersion: 1, entries: [] })
    // This earlier-started POST now commits, after the authoritative GET captured empty v1.
    expect(input.historyVersion).toBe(server.historyVersion)
    const entry = { requestId: input.requestId, sourceId: input.sourceId, title: input.title, url: input.url, viewedAt: 123 }
    server = { historyVersion: 1, entries: [entry] }
    h.setHistory(server)
    readingAck.resolve(structuredClone(server))
    await reading
    expect(h.client.getSnapshot().history.entries).toEqual([entry])
    authoritativeAck.resolve(captured)
    expect(await deletion).toBe(true)
    const afterDelete = structuredClone(h.client.getSnapshot().history)
    h.intercept(undefined)
    await h.client.loadHistory()
    expect({ afterDelete, afterLoad: h.client.getSnapshot().history }).toEqual({
      afterDelete: { historyVersion: 1, entries: [entry] },
      afterLoad: { historyVersion: 1, entries: [entry] },
    })
    expect(h.client.getSnapshot().historyStatus).toBe("synced")
  })
  it("uses the Cloudflare-compatible POST deletion endpoint with an explicit JSON body", async () => {
    const h = harness()
    await h.client.initialize()
    expect(await h.client.deleteHistory("https://example.com/a")).toBe(true)
    expect(h.requests.find(r => r.path === "/history/delete")?.body).toEqual({ url: "https://example.com/a" })
    expect(h.requests.find(r => r.path === "/history/delete")?.method).toBe("POST")
  })
  it("queues an explicit edit during initial account loading but uploads only after cloud load", async () => {
    const h = harness()
    const wait = deferred<PreferencesSnapshot>()
    h.intercept((p, o) => p === "/preferences" && !o.method ? wait.promise : undefined)
    const loading = h.client.initialize()
    while (!h.client.getSnapshot().user) await Promise.resolve()
    await h.client.updatePreferences({ focus: ["nowcoder", "v2ex"] })
    expect(h.requests.filter(r => r.body)).toEqual([])
    h.setCloud({ version: 4, preferences: { focus: ["freebuf"], theme: "light", column: "world" } })
    wait.resolve({ version: 4, preferences: { focus: ["freebuf"], theme: "light", column: "world" } })
    await loading
    expect(h.client.getSnapshot().preferences).toEqual({ focus: ["freebuf", "v2ex"], theme: "light", column: "world" })
  })
  it("does not write guest storage for edits made while the Cookie identity is still unresolved", async () => {
    const h = harness()
    await h.client.updatePreferences({ theme: "light" })
    expect(h.persisted).toEqual([])
    await h.client.initialize()
    expect(h.client.getSnapshot().preferences.theme).toBe("light")
    expect(h.persisted).toEqual([])
  })
  it("retains a pre-session explicit edit on screen if the subsequent cloud read fails", async () => {
    const h = harness()
    await h.client.updatePreferences({ theme: "light" })
    h.intercept(p => p === "/preferences" ? Promise.reject(new Error("offline")) : undefined)
    await h.client.initialize()
    expect(h.client.getSnapshot().status).toBe("error")
    expect(h.client.getSnapshot().preferences.theme).toBe("light")
    expect(h.persisted).toEqual([])
  })
  it("persists pre-session guest edits only after a 401 confirms the visitor is a guest", async () => {
    const h = harness()
    h.setUser(null)
    await h.client.updatePreferences({ theme: "light" })
    expect(h.persisted).toEqual([])
    await h.client.initialize()
    expect(h.client.getSnapshot().status).toBe("guest")
    expect(h.client.getSnapshot().preferences).toEqual({ ...guest, theme: "light" })
    expect(h.persisted).toEqual([{ ...guest, theme: "light" }])
  })
  it("does not let a late A history response mutate B after direct identity switching", async () => {
    const h = harness()
    await h.client.initialize()
    const wait = deferred<HistorySnapshot>()
    h.intercept((p, o) => p === "/history" && !o.method ? wait.promise : undefined)
    const old = h.client.loadHistory()
    h.intercept(undefined)
    h.setUser(session("B"))
    await h.client.refreshSession()
    wait.resolve({ historyVersion: 9, entries: [{ requestId: "A-only-click", sourceId: "nowcoder", title: "A private record", url: "https://example.com/a", viewedAt: 1 }] })
    await old
    expect(h.client.getSnapshot().user?.account.id).toBe("B")
    expect(h.client.getSnapshot().history).toEqual({ historyVersion: 0, entries: [] })
  })
  it("retries an offline reading with the same id, and never adds guest history", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept((p, o) => p === "/history" && o.method === "POST" ? Promise.reject(new Error("offline")) : undefined)
    await h.client.recordReading({ sourceId: "nowcoder", title: "Read", url: "https://example.com/a" })
    expect(h.client.getSnapshot().historyStatus).toBe("pending")
    h.intercept(undefined)
    await h.client.retry()
    const writes = h.requests.filter(r => r.path === "/history" && r.body)
    expect(writes).toHaveLength(2)
    expect(writes[0].body).toEqual(writes[1].body)
    await h.client.logout()
    await h.client.recordReading({ sourceId: "nowcoder", title: "guest", url: "https://example.com/g" })
    expect(h.requests.filter(r => r.path === "/history" && r.body)).toHaveLength(2)
  })
  it("keeps history visible and reports failure until deletion is confirmed", async () => {
    const h = harness()
    const entry = { requestId: "keep-record", sourceId: "nowcoder", title: "Read", url: "https://example.com/a", viewedAt: 1 }
    h.intercept((p, o) => p === "/history" && !o.method ? Promise.resolve({ historyVersion: 0, entries: [entry] }) : undefined)
    await h.client.initialize()
    h.intercept((p, o) => p === "/history/delete" && o.method === "POST" ? Promise.reject(new Error("offline")) : undefined)
    expect(await h.client.deleteHistory()).toBe(false)
    expect(h.client.getSnapshot().history.entries).toEqual([entry])
    expect(h.client.getSnapshot().historyStatus).toBe("error")
  })
  it("uses the phone challenge/verify and POST WeChat contracts without retaining secrets", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept((p) => {
      if (p === "/phone/send") return Promise.resolve({ challengeId: "challenge-id", retryAfter: 60 })
      if (p === "/wechat/start") return Promise.resolve({ url: "https://open.weixin.qq.com/connect/qrconnect?state=state-value" })
    })
    expect(await h.client.sendOTP({ phone: "+8613800000000", turnstileToken: "proof", purpose: "bind" })).toEqual({ challengeId: "challenge-id", retryAfter: 60 })
    await h.client.bindPhone({ challengeId: "challenge-id", code: "123456" })
    expect(await h.client.startWechat("bind")).toBe("https://open.weixin.qq.com/connect/qrconnect?state=state-value")
    expect(h.requests.find(r => r.path === "/phone/verify")?.body).toEqual({ challengeId: "challenge-id", code: "123456" })
    expect(h.requests.find(r => r.path === "/wechat/start")?.body).toEqual({ purpose: "bind" })
    expect(JSON.stringify(h.client.getSnapshot())).not.toContain("123456")
    expect(JSON.stringify(h.client.getSnapshot())).not.toContain("proof")
  })
  it("does not retry a rate-limited SMS request automatically", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept(p => p === "/phone/send" ? Promise.reject(new AccountRequestError(429)) : undefined)
    await expect(h.client.sendOTP({ phone: "+8613800000000", turnstileToken: "proof", purpose: "login" })).rejects.toMatchObject({ status: 429 })
    await h.client.retry()
    expect(h.requests.filter(r => r.path === "/phone/send")).toHaveLength(1)
  })
  it("expires account state if binding discovers a revoked session", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept(p => p === "/phone/verify" ? Promise.reject(new AccountRequestError(401)) : undefined)
    await expect(h.client.bindPhone({ challengeId: "challenge-id", code: "123456" })).rejects.toMatchObject({ status: 401 })
    expect(h.client.getSnapshot().user).toBe(null)
    expect(h.client.getSnapshot().preferences).toEqual(guest)
  })
  it("expires account state if WeChat binding discovers a revoked session", async () => {
    const h = harness()
    await h.client.initialize()
    h.intercept(p => p === "/wechat/start" ? Promise.reject(new AccountRequestError(401)) : undefined)
    await expect(h.client.startWechat("bind")).rejects.toMatchObject({ status: 401 })
    expect(h.client.getSnapshot().user).toBe(null)
  })
  it("finishes pending history when older concurrent clicks respond after newer ones", async () => {
    const h = harness()
    await h.client.initialize()
    const old = deferred<HistorySnapshot>()
    const recent = deferred<HistorySnapshot>()
    h.intercept((p, o) => p === "/history" && o.method === "POST" ? (o.body as { title: string }).title === "old" ? old.promise : recent.promise : undefined)
    const first = h.client.recordReading({ sourceId: "nowcoder", title: "old", url: "https://example.com/old" })
    const second = h.client.recordReading({ sourceId: "nowcoder", title: "recent", url: "https://example.com/recent" })
    const recentEntry = { requestId: "recent-id", sourceId: "nowcoder" as const, title: "recent", url: "https://example.com/recent", viewedAt: 2 }
    const oldEntry = { requestId: "old-id", sourceId: "nowcoder" as const, title: "old", url: "https://example.com/old", viewedAt: 1 }
    recent.resolve({ historyVersion: 0, entries: [recentEntry] })
    await second
    old.resolve({ historyVersion: 0, entries: [oldEntry] })
    await first
    expect(h.client.getSnapshot().historyStatus).toBe("synced")
    expect(h.client.getSnapshot().history.entries).toEqual([recentEntry, oldEntry])
  })
  it("does not report an old read's network error after a confirmed history deletion", async () => {
    const h = harness()
    await h.client.initialize()
    let reject!: (error: Error) => void
    const old = new Promise<HistorySnapshot>((_resolve, r) => {
      reject = r
    })
    let reads = 0
    h.intercept((p, o) => p === "/history" && !o.method && ++reads === 1 ? old : undefined)
    const loading = h.client.loadHistory()
    await h.client.deleteHistory()
    reject(new Error("old read offline"))
    await loading
    expect(h.client.getSnapshot().historyStatus).toBe("synced")
    expect(h.client.getSnapshot().error).toBeUndefined()
  })
})

describe("last column restoration", () => {
  it("keeps the home page on today's headlines regardless of the saved column", () => {
    const restore = new ColumnRestoration("/")
    expect(restore.update("/", false, "tech")).toEqual({})
    expect(restore.update("/", true, "world")).toEqual({})
    expect(restore.update("/", true, "china")).toEqual({})
    expect(restore.update("/", true, "tech")).toEqual({})
  })
  it("retains navigation performed before a delayed cloud load and only saves explicit changes", () => {
    const restore = new ColumnRestoration("/")
    expect(restore.update("/c/tech", false, "hottest")).toEqual({})
    expect(restore.update("/c/tech", true, "world")).toEqual({ save: "tech" })
    expect(restore.update("/c/tech", true, "china")).toEqual({})
    expect(restore.update("/", true, "china")).toEqual({ save: "hottest" })
  })
  it("treats a directly opened column link as explicit navigation", () => {
    const restore = new ColumnRestoration("/c/finance")
    expect(restore.update("/c/finance", true, "world")).toEqual({ save: "finance" })
  })
})

describe("cookie transport and guest storage", () => {
  it("sends credentials and JSON only, interpreting the actual H3 nested 409 body", async () => {
    const calls: { input: string, init?: RequestInit & { cache?: string } }[] = []
    const request = createAccountRequest(async (input, init) => {
      calls.push({ input: String(input), init })
      return new Response(JSON.stringify({ data: { snapshot: { version: 5, preferences: defaults } } }), { status: 409 })
    })
    await expect(request("/preferences", { method: "PATCH", body: { version: 1, patch: { theme: "dark" } } })).rejects.toMatchObject({ status: 409, snapshot: { version: 5 } })
    expect(calls[0].input).toBe("/api/account/preferences")
    expect(calls[0].init?.credentials).toBe("same-origin")
    expect(calls[0].init?.cache).toBe("no-store")
    expect(calls[0].init?.headers).toEqual({ "Content-Type": "application/json" })
  })
  it("never migrates old JWT account metadata into the guest import candidate", () => {
    const values = new Map([["jwt", "old-token"], ["metadata", JSON.stringify({ data: { focus: ["freebuf"] } })], ["color-scheme", JSON.stringify("light")]])
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => {
      values.set(k, v)
    }, removeItem: (k: string) => {
      values.delete(k)
    } }
    expect(readGuestPreferences(storage)).toEqual({ focus: [], theme: "dark", column: "hottest" })
    saveGuestPreferences(storage, guest)
    expect(readGuestPreferences(storage)).toEqual(guest)
    expect(values.get("metadata")).toContain("freebuf")
  })
  it("clears only retired account keys, preserving guest and unrelated browser storage", () => {
    const values = new Map([["jwt", "old-token"], ["user", "old-user"], ["login", "old-config"], ["metadata", "old-account-focus"], ["color-scheme", "\"light\""], ["unrelated", "keep"]])
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => {
      values.set(k, v)
    }, removeItem: (k: string) => {
      values.delete(k)
    } }
    saveGuestPreferences(storage, guest)
    clearLegacyAccountStorage(storage)
    expect(readGuestPreferences(storage)).toEqual(guest)
    expect(values.get("unrelated")).toBe("keep")
    expect(values.has("jwt")).toBe(false)
    expect(values.has("user")).toBe(false)
    expect(values.has("login")).toBe(false)
    expect(values.has("metadata")).toBe(false)
    expect(values.has("color-scheme")).toBe(false)
  })
})
