import type { AccountPreferences, HistorySnapshot, PreferencesSnapshot, ReadingInput } from "./account"
import { validatePreferencesPatch, validateReadingInput } from "./account"
import type { ColumnID } from "./types"
import { columns } from "./metadata"
import { LayoutCapacityError, emptyLayout, rebaseLayout } from "./portal-layout"

export interface PublicAccountConfig {
  enabled: boolean
  methods: { phone: boolean, wechat: boolean }
  turnstileSiteKey?: string
}
export interface AccountSession {
  account: { id: string, createdAt: number }
  identities: { provider: "phone" | "wechat", label: string }[]
}
export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE"
  body?: unknown
  signal?: AbortSignal
  expectedIdentity?: string
}
export type AccountRequest = <T>(path: string, options?: RequestOptions) => Promise<T>
export type PhonePurpose = "login" | "bind"
export interface PhoneSendInput {
  phone: string
  turnstileToken: string
  purpose: PhonePurpose
}
export interface PhoneVerificationInput {
  challengeId: string
  code: string
}
export interface PhoneChallenge {
  challengeId: string
  retryAfter: number
}
export type ReadingClick = Pick<ReadingInput, "sourceId" | "title" | "url">

export class AccountRequestError extends Error {
  readonly snapshot: unknown
  constructor(public readonly status: number, body?: unknown) {
    // Never retain request bodies (phone, OTP, Turnstile proof) in errors or logs.
    super(status === 412 ? "账号已变化，请重新确认登录状态" : status === 401 ? "登录已过期，请重新登录" : status === 429 ? "操作频繁，请稍后重试" : status === 409 ? "数据已更新，请重试" : "账号请求失败，请重试")
    this.snapshot = (body as { data?: { snapshot?: unknown } } | undefined)?.data?.snapshot
  }
}

/** Reapply the actual toggle intent, never the old device's entire source list. */
export function rebasePreferenceIntent(before: AccountPreferences, patch: Partial<AccountPreferences>, fresh: PreferencesSnapshot): Partial<AccountPreferences> {
  const result = { ...patch }
  if (patch.layout) result.layout = rebaseLayout(before.layout ?? emptyLayout(), patch.layout, fresh.preferences.layout ?? emptyLayout())
  if (patch.focus) {
    const removed = new Set(before.focus.filter(id => !patch.focus!.includes(id)))
    const added = patch.focus.filter(id => !before.focus.includes(id))
    result.focus = [...new Set([...fresh.preferences.focus.filter(id => !removed.has(id)), ...added])]
    const beforeOrder = before.focus.filter(id => patch.focus!.includes(id))
    const changedOrder = patch.focus.filter(id => before.focus.includes(id))
    if (beforeOrder.join("\0") !== changedOrder.join("\0")) {
      result.focus = [...patch.focus.filter(id => result.focus!.includes(id)), ...result.focus.filter(id => !patch.focus!.includes(id))]
    }
  }
  return result
}

export interface AccountClientSnapshot {
  status: "guest" | "loading" | "authenticated" | "error"
  user: AccountSession | null
  config: PublicAccountConfig | null
  preferences: AccountPreferences
  history: HistorySnapshot
  generation: number
  syncStatus: "idle" | "loading" | "syncing" | "synced" | "pending"
  historyStatus: "idle" | "loading" | "synced" | "pending" | "error"
  guestImportAvailable: boolean
  error?: string
  layoutWarning?: string
}
interface Intent {
  before: AccountPreferences
  patch: Partial<AccountPreferences>
  guestImport?: boolean
}
interface ClientOptions {
  request: AccountRequest
  guest: AccountPreferences
  persistGuest?: (preferences: AccountPreferences) => void
  clearAccountCache?: () => void
}
const copy = (p: AccountPreferences): AccountPreferences => structuredClone(p)
const emptyHistory = (): HistorySnapshot => ({ historyVersion: 0, entries: [] })
function pristine(snapshot?: PreferencesSnapshot): boolean {
  return !!snapshot && snapshot.version === 0 && snapshot.preferences.focus.length === 0
    && snapshot.preferences.theme === "auto" && snapshot.preferences.column === "hottest" && !snapshot.preferences.layout
}

/** In-memory only. Every account response belongs to one cancellable generation. */
export class AccountClientController {
  private state: AccountClientSnapshot
  private guest: AccountPreferences
  private abort = new AbortController()
  private listeners = new Set<() => void>()
  private cloud?: PreferencesSnapshot
  private pending: Intent[] = []
  private flushing?: Promise<void>
  private pendingReadings: ReadingInput[] = []
  private historyEpoch = 0
  private historySequence = 0
  private appliedHistorySequence = 0
  private historyConfirmationRevision = 0
  private historyDeletion = Promise.resolve(false)
  private logoutPending = false
  private logoutIdentity?: string
  private reconciling = false
  private layoutWarning?: string
  private identityListeners = new Set<() => void>()

  constructor(private readonly options: ClientOptions) {
    this.guest = copy(options.guest)
    this.state = { status: "loading", user: null, config: null, preferences: copy(this.guest), history: emptyHistory(), generation: 0, syncStatus: "loading", historyStatus: "idle", guestImportAvailable: false }
  }

  getSnapshot = (): AccountClientSnapshot => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onIdentityChange = (listener: () => void): (() => void) => {
    this.identityListeners.add(listener)
    return () => {
      this.identityListeners.delete(listener)
    }
  }

  private identityChanged() {
    for (const listener of this.identityListeners) listener()
  }

  private publish(update: Partial<AccountClientSnapshot>) {
    this.state = { ...this.state, ...update, layoutWarning: this.layoutWarning }
    for (const listener of this.listeners) listener()
  }

  private advance() {
    this.abort.abort()
    this.abort = new AbortController()
    this.flushing = undefined
    this.historyDeletion = Promise.resolve(false)
    this.historyConfirmationRevision = 0
    this.historyEpoch++
    this.publish({ generation: this.state.generation + 1 })
    return this.state.generation
  }

  private current(generation: number) {
    return generation === this.state.generation && !this.abort.signal.aborted
  }

  private assertIntentGeneration(generation: number) {
    if (!this.current(generation)) throw new AccountRequestError(412)
  }

  private request<T>(path: string, options: RequestOptions = {}) {
    return this.options.request<T>(path, { expectedIdentity: this.state.user?.account.id, ...options, signal: this.abort.signal })
  }

  private resetAccount() {
    this.layoutWarning = undefined
    this.cloud = undefined
    this.pending = []
    this.pendingReadings = []
    this.options.clearAccountCache?.()
    this.publish({ user: null, preferences: copy(this.guest), history: emptyHistory(), guestImportAvailable: false, historyStatus: "idle" })
  }

  private becomeGuest() {
    if (!this.state.user && !this.logoutPending && this.pending.length) {
      for (const intent of this.pending) this.guest = { ...this.guest, ...intent.patch }
      this.options.persistGuest?.(copy(this.guest))
    }
    this.advance()
    this.resetAccount()
    this.publish({ status: "guest", syncStatus: "idle", error: undefined })
  }

  private async failure(error: unknown, generation: number, update: Partial<AccountClientSnapshot>) {
    if (!this.current(generation)) return
    if (error instanceof AccountRequestError && error.status === 412) {
      this.advance()
      this.logoutPending = false
      this.logoutIdentity = undefined
      this.resetAccount()
      this.publish({ status: "loading", syncStatus: "loading", error: undefined })
      // A mismatch never enters CAS retry or transfers the previous identity's queue.
      // Bound discovery retries if the shared Cookie keeps changing while we reload.
      if (this.reconciling) {
        this.publish({ status: "error", syncStatus: "pending", error: error.message })
        return
      }
      this.reconciling = true
      try {
        await this.refreshSession()
      } finally {
        this.reconciling = false
      }
    } else if (error instanceof AccountRequestError && error.status === 401) {
      this.becomeGuest()
    } else {
      this.publish({ ...update, error: "连接失败，数据尚未同步，可重试" })
    }
  }

  private rebaseIntent(intent: Intent, preferences: AccountPreferences): Partial<AccountPreferences> {
    try {
      return rebasePreferenceIntent(intent.before, intent.patch, { version: 0, preferences })
    } catch (error) {
      if (!(error instanceof LayoutCapacityError)) throw error
      // Reject only this unsaved layout edit. Never prune confirmed remote modules.
      this.layoutWarning = error.message
      delete intent.patch.layout
      return rebasePreferenceIntent(intent.before, intent.patch, { version: 0, preferences })
    }
  }

  private optimistic(): AccountPreferences {
    let preferences = copy(this.cloud?.preferences ?? this.state.preferences)
    for (const intent of this.pending) preferences = { ...preferences, ...this.rebaseIntent(intent, preferences) }
    return preferences
  }

  initialize = async () => {
    await this.refreshSession()
    // Also covers a newly mounted page after the provider's login redirect.
    if (this.state.status === "authenticated" || this.state.status === "guest") this.identityChanged()
  }

  reconfirmSession = async () => {
    // Resume/other-tab hints hide stale personal display until the Cookie is confirmed.
    // Keep the known owner internally so queued edits are retained only for that owner.
    this.publish({ preferences: copy(this.guest), history: emptyHistory() })
    await this.refreshSession()
  }

  refreshSession = async () => {
    // A failed revocation may not be replaced by silently re-authenticating.
    if (this.logoutPending) return this.logout()
    const generation = this.advance()
    this.publish({ status: "loading", syncStatus: "loading", guestImportAvailable: false, error: undefined })
    try {
      const config = await this.request<PublicAccountConfig>("/config")
      if (!this.current(generation)) return
      this.publish({ config })
      if (!config.enabled) {
        this.becomeGuest()
        return
      }
      const user = await this.request<AccountSession>("/session")
      if (!this.current(generation)) return
      if (user.account.id !== this.state.user?.account.id) {
        // Explicit edits during boot belong to the as-yet unresolved Cookie identity.
        const unresolved = this.state.user ? [] : this.pending
        this.resetAccount()
        this.pending = unresolved
      }
      this.publish({ user, preferences: this.optimistic(), historyStatus: "loading" })
      const [cloud, history] = await Promise.all([
        this.request<PreferencesSnapshot>("/preferences"),
        this.request<HistorySnapshot>("/history"),
      ])
      if (!this.current(generation)) return
      this.cloud = cloud
      this.publish({ status: "authenticated", preferences: this.optimistic(), history, historyStatus: "synced", syncStatus: this.pending.length ? "pending" : "synced", guestImportAvailable: pristine(cloud) && this.pending.length === 0, error: undefined })
      if (this.pending.length) await this.flush()
    } catch (error) {
      await this.failure(error, generation, { status: "error", syncStatus: "pending", historyStatus: "error" })
    }
  }

  updatePreferences = async (value: Partial<AccountPreferences>) => {
    const patch = validatePreferencesPatch(value)
    if (!Object.keys(patch).length) return
    if (this.logoutPending) return
    if (patch.layout) this.layoutWarning = undefined
    if (!this.state.user && this.state.status === "guest") {
      this.guest = { ...this.guest, ...patch }
      this.options.persistGuest?.(copy(this.guest))
      this.publish({ preferences: copy(this.guest) })
      return
    }
    this.pending.push({ before: copy(this.state.preferences), patch })
    this.publish({ preferences: { ...this.state.preferences, ...patch }, syncStatus: "pending", guestImportAvailable: false })
    if (this.state.status === "authenticated") await this.flush()
  }

  importGuest = async () => {
    if (!this.state.user || !this.state.guestImportAvailable || !pristine(this.cloud) || this.pending.length) return
    this.pending.push({ before: copy(this.state.preferences), patch: { focus: [...this.guest.focus], theme: this.guest.theme, ...(this.guest.layout ? { layout: structuredClone(this.guest.layout) } : {}) }, guestImport: true })
    this.publish({ preferences: this.optimistic(), guestImportAvailable: false, syncStatus: "pending" })
    await this.flush()
  }

  private flush(): Promise<void> {
    if (this.flushing) return this.flushing
    const generation = this.state.generation
    const run = async () => {
      while (this.current(generation) && this.cloud && this.pending.length && this.state.status === "authenticated") {
        const batch = [...this.pending]
        let conflicts = 0
        this.publish({ syncStatus: "syncing", error: undefined })
        while (this.current(generation)) {
          let preferences = copy(this.cloud!.preferences)
          let patch: Partial<AccountPreferences> = {}
          for (const intent of batch) {
            patch = { ...patch, ...this.rebaseIntent(intent, preferences) }
            preferences = { ...preferences, ...patch }
          }
          if (!Object.keys(patch).length) {
            this.pending.splice(0, batch.length)
            this.publish({ preferences: this.optimistic(), syncStatus: this.pending.length ? "pending" : "synced" })
            break
          }
          try {
            const cloud = await this.request<PreferencesSnapshot>("/preferences", { method: "PATCH", body: { version: this.cloud!.version, patch } })
            if (!this.current(generation)) return
            this.cloud = cloud
            this.pending.splice(0, batch.length)
            this.publish({ preferences: this.optimistic(), syncStatus: this.pending.length ? "pending" : "synced", error: undefined })
            break
          } catch (error) {
            if (!this.current(generation)) return
            if (error instanceof AccountRequestError && error.status === 409 && error.snapshot) {
              this.cloud = error.snapshot as PreferencesSnapshot
              // Import is a one-time CAS choice, never an instruction to overwrite an existing account.
              if (batch.some(intent => intent.guestImport)) {
                this.pending.splice(0, batch.length)
                this.publish({ preferences: this.optimistic(), syncStatus: this.pending.length ? "pending" : "synced", guestImportAvailable: false })
                break
              }
              this.publish({ preferences: this.optimistic() })
              if (++conflicts < 3) continue
            }
            await this.failure(error, generation, { syncStatus: "pending" })
            return
          }
        }
      }
    }
    const promise = run().finally(() => {
      if (this.current(generation)) this.flushing = undefined
    })
    this.flushing = promise
    return promise
  }

  retry = async () => {
    if (this.logoutPending) {
      await this.logout()
      return
    }
    if (this.state.status === "error" || !this.cloud) {
      await this.refreshSession()
      return
    }
    await this.flush()
    if (this.pendingReadings.length) {
      const pending = [...this.pendingReadings]
      for (const input of pending) {
        if (!this.pendingReadings.includes(input)) break
        await this.saveReading(input)
      }
    } else if (this.state.historyStatus === "error") {
      await this.loadHistory()
    }
  }

  logout = async () => {
    const generation = this.advance()
    this.logoutIdentity ??= this.state.user?.account.id
    this.logoutPending = true
    this.resetAccount()
    this.publish({ status: "loading", syncStatus: "loading", error: undefined })
    try {
      await this.request("/logout", { method: "POST", expectedIdentity: this.logoutIdentity })
      if (!this.current(generation)) return
      this.logoutPending = false
      this.logoutIdentity = undefined
      this.identityChanged()
      this.publish({ status: "guest", syncStatus: "idle", error: undefined })
    } catch (error) {
      // 401 also means there is no live session left to revoke.
      if (this.current(generation) && error instanceof AccountRequestError && error.status === 401) {
        this.logoutPending = false
        this.publish({ status: "guest", syncStatus: "idle", error: undefined })
      } else {
        await this.failure(error, generation, { status: "error", syncStatus: "pending" })
      }
    }
  }

  sendOTP = async (input: PhoneSendInput, intentGeneration = this.state.generation): Promise<PhoneChallenge> => {
    this.assertIntentGeneration(intentGeneration)
    if (this.logoutPending) throw new AccountRequestError(409)
    const generation = this.state.generation
    try {
      const challenge = await this.request<PhoneChallenge>("/phone/send", { method: "POST", body: input })
      if (!this.current(generation)) throw new AccountRequestError(409)
      return challenge
    } catch (error) {
      if (this.current(generation) && error instanceof AccountRequestError && [401, 412].includes(error.status)) await this.failure(error, generation, {})
      throw error
    }
  }

  loginPhone = async (input: PhoneVerificationInput, intentGeneration = this.state.generation) => {
    this.assertIntentGeneration(intentGeneration)
    if (this.logoutPending) throw new AccountRequestError(409)
    const expectedIdentity = this.state.user?.account.id
    const generation = this.advance()
    this.resetAccount()
    this.publish({ status: "loading", syncStatus: "loading" })
    try {
      await this.request("/phone/verify", { method: "POST", body: input, expectedIdentity })
      this.identityChanged()
      if (this.current(generation)) await this.refreshSession()
    } catch (error) {
      if (this.current(generation)) {
        if (error instanceof AccountRequestError && error.status === 412) await this.failure(error, generation, {})
        else this.publish({ status: "guest", syncStatus: "idle" })
        throw error
      }
    }
  }

  bindPhone = async (input: PhoneVerificationInput, intentGeneration = this.state.generation) => {
    this.assertIntentGeneration(intentGeneration)
    if (!this.state.user || this.logoutPending) throw new AccountRequestError(401)
    const generation = this.state.generation
    try {
      await this.request("/phone/verify", { method: "POST", body: input })
      if (!this.current(generation)) throw new AccountRequestError(409)
      this.identityChanged()
      await this.refreshSession()
    } catch (error) {
      if (this.current(generation) && error instanceof AccountRequestError && [401, 412].includes(error.status)) await this.failure(error, generation, {})
      throw error
    }
  }

  startWechat = async (purpose: PhonePurpose = "login", intentGeneration = this.state.generation): Promise<string> => {
    this.assertIntentGeneration(intentGeneration)
    if (this.logoutPending || (purpose === "bind" && !this.state.user)) throw new AccountRequestError(401)
    const generation = this.state.generation
    try {
      const { url } = await this.request<{ url: string }>("/wechat/start", { method: "POST", body: { purpose } })
      if (!this.current(generation)) throw new AccountRequestError(409)
      const destination = new URL(url)
      if (destination.protocol !== "https:" || destination.hostname !== "open.weixin.qq.com") throw new AccountRequestError(400)
      return url
    } catch (error) {
      if (this.current(generation) && error instanceof AccountRequestError && [401, 412].includes(error.status)) await this.failure(error, generation, {})
      throw error
    }
  }

  private acceptHistory(history: HistorySnapshot, generation: number, epoch: number, sequence: number, authoritativeBoundary?: number) {
    if (!this.current(generation) || epoch !== this.historyEpoch || history.historyVersion < this.state.history.historyVersion) return
    const confirmedDuringRead = authoritativeBoundary !== undefined && this.historyConfirmationRevision > authoritativeBoundary
    if (history.historyVersion === this.state.history.historyVersion && (authoritativeBoundary === undefined || confirmedDuringRead)) {
      // At the same deletion version, out-of-order reads can only add newer clicks.
      // Merge by URL and server time so neither a slow GET nor a POST can lose a click.
      const entries = new Map(this.state.history.entries.map(entry => [entry.url, entry]))
      for (const entry of history.entries) {
        if (!entries.has(entry.url) || entries.get(entry.url)!.viewedAt <= entry.viewedAt) entries.set(entry.url, entry)
      }
      history = { ...history, entries: [...entries.values()].sort((a, b) => b.viewedAt - a.viewedAt || a.url.localeCompare(b.url)).slice(0, 200) }
    }
    // Request-start order says nothing about server commit order. Count accepted
    // snapshots so a delayed read cannot discard a click confirmed after it began.
    this.historyConfirmationRevision++
    this.appliedHistorySequence = Math.max(sequence, this.appliedHistorySequence)
    this.publish({ history, historyStatus: this.pendingReadings.length ? "pending" : "synced", error: undefined })
  }

  loadHistory = async () => {
    if (!this.state.user || this.state.status !== "authenticated") return
    const generation = this.state.generation
    const epoch = this.historyEpoch
    const sequence = ++this.historySequence
    this.publish({ historyStatus: "loading" })
    try {
      const history = await this.request<HistorySnapshot>("/history")
      this.acceptHistory(history, generation, epoch, sequence)
    } catch (error) {
      if (epoch === this.historyEpoch && sequence >= this.appliedHistorySequence) await this.failure(error, generation, { historyStatus: "error" })
    }
  }

  recordReading = async (click: ReadingClick) => {
    if (!this.state.user || this.state.status !== "authenticated") return
    const input = validateReadingInput({ ...click, requestId: crypto.randomUUID(), historyVersion: this.state.history.historyVersion })
    this.pendingReadings.push(input)
    await this.saveReading(input)
  }

  private async saveReading(input: ReadingInput) {
    const generation = this.state.generation
    const epoch = this.historyEpoch
    const sequence = ++this.historySequence
    try {
      const history = await this.request<HistorySnapshot>("/history", { method: "POST", body: input })
      if (!this.current(generation) || epoch !== this.historyEpoch) return
      this.pendingReadings = this.pendingReadings.filter(item => item !== input)
      this.acceptHistory(history, generation, epoch, sequence)
    } catch (error) {
      if (!this.current(generation) || epoch !== this.historyEpoch) return
      if (error instanceof AccountRequestError && error.status === 409 && error.snapshot) {
        const snapshot = error.snapshot as HistorySnapshot
        this.pendingReadings = this.pendingReadings.filter(reading => reading.historyVersion >= snapshot.historyVersion)
        this.acceptHistory(snapshot, generation, epoch, sequence)
      } else {
        await this.failure(error, generation, { historyStatus: "pending" })
      }
    }
  }

  deleteHistory = async (url?: string): Promise<boolean> => {
    const generation = this.state.generation
    const remove = async () => {
      if (!this.current(generation) || !this.state.user || this.state.status !== "authenticated") return false
      const epoch = ++this.historyEpoch
      this.pendingReadings = []
      this.publish({ historyStatus: "loading" })
      try {
        const { historyVersion } = await this.request<{ historyVersion: number }>("/history/delete", { method: "POST", body: url ? { url } : {} })
        if (!this.current(generation) || epoch !== this.historyEpoch) return false
        // A version-only acknowledgement cannot prove that our retained local URLs
        // survived other devices' deletions. Read the authoritative list instead.
        const sequence = ++this.historySequence
        const confirmationBoundary = this.historyConfirmationRevision
        const history = await this.request<HistorySnapshot>("/history")
        if (!this.current(generation) || epoch !== this.historyEpoch) return false
        if (history.historyVersion < historyVersion) throw new AccountRequestError(409)
        this.acceptHistory(history, generation, epoch, sequence, confirmationBoundary)
        return true
      } catch (error) {
        if (epoch === this.historyEpoch) await this.failure(error, generation, { historyStatus: "error" })
        return false
      }
    }
    // A second single-delete must observe the first deletion's server snapshot.
    // advance() resets this queue so another account never waits on an old request.
    const deletion = this.historyDeletion.then(remove, remove)
    this.historyDeletion = deletion
    return deletion
  }

  /** Provider unmount closes the lifetime as well as in-flight work. */
  dispose = () => {
    this.advance()
    this.listeners.clear()
    this.identityListeners.clear()
  }
}

export interface GuestStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}
export const GUEST_PREFERENCES_KEY = "jingman-guest-preferences"
export const defaultGuestPreferences: AccountPreferences = { focus: [], theme: "dark", column: "hottest" }

export function createAccountRequest(fetcher: typeof fetch = fetch): AccountRequest {
  return async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
    const init = {
      method: options.method ?? "GET",
      credentials: "same-origin" as const,
      cache: "no-store" as const,
      signal: options.signal,
      headers: {
        ...(options.expectedIdentity === undefined ? {} : { "X-Account-Identity": options.expectedIdentity }),
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }
    const response = await fetcher(`/api/account${path}`, init)
    const body = await response.json().catch(() => undefined)
    if (!response.ok) throw new AccountRequestError(response.status, body)
    return body as T
  }
}

export function readGuestPreferences(storage: GuestStorage): AccountPreferences {
  const fallback = { ...defaultGuestPreferences, focus: [] }
  try {
    const stored = storage.getItem(GUEST_PREFERENCES_KEY)
    if (stored) return { ...fallback, ...validatePreferencesPatch(JSON.parse(stored)) }
    // Legacy authenticated metadata cannot safely be attributed to a guest.
    if (storage.getItem("jwt") || storage.getItem("user")) return fallback
    const legacy = JSON.parse(storage.getItem("metadata") ?? "null")
    const theme = JSON.parse(storage.getItem("color-scheme") ?? "\"dark\"")
    return { ...fallback, ...validatePreferencesPatch({ focus: legacy?.data?.focus ?? [], theme }) }
  } catch {
    return fallback
  }
}
export function saveGuestPreferences(storage: GuestStorage, preferences: AccountPreferences) {
  try {
    storage.setItem(GUEST_PREFERENCES_KEY, JSON.stringify(preferences))
  } catch { /* Private mode or storage quota must not break news access. */ }
}
export function clearLegacyAccountStorage(storage: GuestStorage) {
  let legacyAccount = false
  try {
    legacyAccount = !!storage.getItem("jwt") || !!storage.getItem("user")
  } catch { /* Storage may be unavailable. */ }
  const keys = ["jwt", "user", "login", ...(legacyAccount ? ["metadata", "color-scheme"] : [])]
  for (const key of keys) {
    try {
      storage.removeItem(key)
    } catch { /* Storage may be unavailable. */ }
  }
}

/** Opening the home page may restore once; an explicit route always wins. */
export class ColumnRestoration {
  private lastPath: string
  private pending: ColumnID | null
  private restored = false
  private navigated = false
  private expectedPath?: string
  private identity?: string

  constructor(private readonly initialPath: string) {
    this.lastPath = initialPath
    this.pending = initialPath.startsWith("/c/") ? this.column(initialPath) : null
  }

  private column(path: string): ColumnID | null {
    const id = path === "/" ? "hottest" : path.startsWith("/c/") ? path.slice(3) : null
    return id && id in columns ? id as ColumnID : null
  }

  updateAccount(path: string, account: AccountClientSnapshot) {
    const ready = account.status === "authenticated" || account.status === "guest"
    const identity = account.user?.account.id ?? "guest"
    if (ready && identity !== this.identity) {
      this.restored = false
      if (this.identity !== undefined && (this.navigated || this.initialPath !== "/")) this.pending = this.column(path)
      this.identity = identity
    }
    return this.update(path, ready, account.preferences.column)
  }

  update(path: string, ready: boolean, savedColumn: ColumnID): { restore?: ColumnID, save?: ColumnID } {
    if (path !== this.lastPath) {
      if (path !== this.expectedPath) {
        this.navigated = true
        this.pending = this.column(path)
      }
      this.expectedPath = undefined
      this.lastPath = path
    }
    if (!ready) return {}
    if (!this.restored) {
      this.restored = true
      if (!this.navigated && this.initialPath === "/" && path !== `/c/${savedColumn}` && !(path === "/" && savedColumn === "hottest")) {
        this.expectedPath = `/c/${savedColumn}`
        return { restore: savedColumn }
      }
    }
    if (this.expectedPath) return {}
    const pending = this.pending
    this.pending = null
    return pending && pending !== savedColumn ? { save: pending } : {}
  }
}
