import type { Database, Primitive } from "db0"
import type { AccountPreferences, HistorySnapshot, PreferencesSnapshot, ReadingInput } from "@shared/account"
import { validatePreferencesPatch, validateReadingInput } from "@shared/account"

export interface AccountRow {
  id: string
  created_at: number
  history_version: number
}

export interface SQLStatement {
  sql: string
  params?: Primitive[]
}

export interface SQLResult<T = Record<string, unknown>> {
  rows: T[]
  changes: number
}

interface PreferenceRow {
  layout: string | null
  focus: string
  theme: AccountPreferences["theme"]
  column_id: AccountPreferences["column"]
  version: number
}

interface NativeStatement {
  reader: boolean
  readonly: boolean
  all: (...params: Primitive[]) => Record<string, unknown>[]
  run: (...params: Primitive[]) => { changes: number }
}
interface SQLiteInstance {
  prepare: (sql: string) => NativeStatement
  transaction: (callback: () => SQLResult[]) => () => SQLResult[]
}
interface D1Statement {
  bind: (...params: Primitive[]) => D1Statement
}
interface D1Result {
  success?: boolean
  results?: Record<string, unknown>[]
  meta?: { changes?: number }
  error?: string
}
interface D1Instance {
  prepare: (sql: string) => D1Statement
  batch: (statements: D1Statement[]) => Promise<D1Result[]>
}

function preferences(row: PreferenceRow | null): PreferencesSnapshot | null {
  if (!row) return null
  return { preferences: validatePreferencesPatch({ focus: JSON.parse(row.focus), theme: row.theme, column: row.column_id, ...(row.layout ? { layout: JSON.parse(row.layout) } : {}) }) as AccountPreferences, version: row.version }
}

/** 服务层负责从会话识别 accountId；SQL 帮助方法仅供可信服务端代码调用。 */
export class AccountStore {
  constructor(private readonly db: Database) {}

  async all<T = Record<string, unknown>>(sql: string, params: Primitive[] = []): Promise<T[]> {
    return await this.db.prepare(sql).all(...params) as T[]
  }

  async get<T = Record<string, unknown>>(sql: string, params: Primitive[] = []): Promise<T | null> {
    return (await this.db.prepare(sql).get(...params) as T | undefined | null) ?? null
  }

  async run(sql: string, params: Primitive[] = []): Promise<{ changes: number }> {
    const result = await this.db.prepare(sql).run(...params) as { success: boolean, changes?: number, meta?: { changes?: number }, error?: string }
    // db0 SQLite 对零变更返回 success=false；不能把正常的 CAS 失败视为数据库故障。
    if (result.error || (result.success === false && (result.meta !== undefined || result.changes === undefined))) throw new Error("数据库写入失败")
    const changes = result.changes ?? result.meta?.changes
    if (changes === undefined) throw new Error("数据库适配器未提供变更数量")
    return { changes }
  }

  /** 原子批处理，仅支持 D1.batch 与 better-sqlite3.transaction；不降级为逐条执行。 */
  async batch(statements: SQLStatement[]): Promise<SQLResult[]> {
    const instance = await this.db.getInstance() as Partial<D1Instance & SQLiteInstance>
    if (typeof instance.batch === "function" && typeof instance.prepare === "function") {
      const d1 = instance as D1Instance
      const results = await d1.batch(statements.map(({ sql, params = [] }) => d1.prepare(sql).bind(...params)))
      return results.map((result) => {
        if (result.success === false || result.error) throw new Error("数据库批处理失败")
        return { rows: result.results ?? [], changes: result.meta?.changes ?? 0 }
      })
    }
    if (typeof instance.transaction === "function" && typeof instance.prepare === "function") {
      const sqlite = instance as SQLiteInstance
      return sqlite.transaction(() => statements.map(({ sql, params = [] }) => {
        const statement = sqlite.prepare(sql)
        if (statement.reader) {
          const rows = statement.all(...params)
          const changes = statement.readonly ? 0 : Number(sqlite.prepare("SELECT changes() AS count").all()[0].count)
          return { rows, changes }
        }
        return { rows: [], changes: statement.run(...params).changes }
      }))()
    }
    throw new Error("当前数据库适配器不支持原子批处理")
  }

  async createAccount(accountId: string, now = Date.now()): Promise<void> {
    await this.batch([
      { sql: "INSERT INTO accounts (id, created_at) VALUES (?, ?)", params: [accountId, now] },
      { sql: "INSERT INTO account_preferences (account_id, updated_at) VALUES (?, ?)", params: [accountId, now] },
    ])
  }

  getAccount(accountId: string): Promise<AccountRow | null> {
    return this.get<AccountRow>("SELECT id, created_at, history_version FROM accounts WHERE id = ?", [accountId])
  }

  async getPreferences(accountId: string): Promise<PreferencesSnapshot | null> {
    return preferences(await this.get<PreferenceRow>("SELECT focus, theme, column_id, layout, version FROM account_preferences WHERE account_id = ?", [accountId]))
  }

  async updatePreferences(accountId: string, version: number, patch: Partial<AccountPreferences>, now = Date.now()): Promise<PreferencesSnapshot | null> {
    const input = validatePreferencesPatch(patch)
    if (!Number.isSafeInteger(version) || version < 0) throw new Error("无效的偏好版本")
    return preferences(await this.get<PreferenceRow>(`UPDATE account_preferences
      SET focus = COALESCE(?, focus), theme = COALESCE(?, theme), column_id = COALESCE(?, column_id), layout = COALESCE(?, layout), version = version + 1, updated_at = ?
      WHERE account_id = ? AND version = ? RETURNING focus, theme, column_id, layout, version`, [input.focus ? JSON.stringify(input.focus) : null, input.theme ?? null, input.column ?? null, input.layout ? JSON.stringify(input.layout) : null, now, accountId, version]))
  }

  async getHistory(accountId: string): Promise<HistorySnapshot | null> {
    // 一个 SELECT 返回版本和记录，避免删除恰好发生在两次读取之间。
    const rows = await this.all<{ history_version: number, requestId: string | null, sourceId: ReadingInput["sourceId"], title: string, url: string, viewedAt: number }>(`
      SELECT a.history_version, h.request_id AS requestId, h.source_id AS sourceId, h.title, h.url, h.viewed_at AS viewedAt
      FROM accounts a LEFT JOIN reading_history h ON h.account_id = a.id WHERE a.id = ?
      ORDER BY h.viewed_at DESC, h.url`, [accountId])
    if (!rows.length) return null
    return { historyVersion: rows[0].history_version, entries: rows.flatMap(row => row.requestId === null
      ? []
      : [{
          requestId: row.requestId,
          sourceId: row.sourceId,
          title: row.title,
          url: row.url,
          viewedAt: row.viewedAt,
        }]) }
  }

  async addReading(accountId: string, value: ReadingInput, now = Date.now()): Promise<"accepted" | "duplicate" | "stale" | "missing"> {
    const input = validateReadingInput(value)
    const operation = crypto.randomUUID()
    const cutoff = now - 24 * 60 * 60 * 1000
    const guard = "EXISTS (SELECT 1 FROM account_history_requests WHERE account_id = ? AND request_id = ? AND operation_id = ?)"
    const guardParams = [accountId, input.requestId, operation]
    const results = await this.batch([
      // 定向删除当前请求的过期凭据，另在相关写请求中有界清理旧凭据。
      { sql: "DELETE FROM account_history_requests WHERE account_id = ? AND request_id = ? AND accepted_at <= ?", params: [accountId, input.requestId, cutoff] },
      { sql: "DELETE FROM account_history_requests WHERE rowid IN (SELECT rowid FROM account_history_requests WHERE accepted_at <= ? ORDER BY accepted_at LIMIT 100)", params: [cutoff] },
      { sql: `INSERT INTO account_history_requests (account_id, request_id, operation_id, accepted_at)
          SELECT id, ?, ?, ? FROM accounts WHERE id = ? AND history_version = ?
          ON CONFLICT(account_id, request_id) DO NOTHING`, params: [input.requestId, operation, now, accountId, input.historyVersion] },
      { sql: `INSERT INTO reading_history (account_id, url, request_id, source_id, title, viewed_at)
          SELECT ?, ?, ?, ?, ?, ? WHERE ${guard}
          ON CONFLICT(account_id, url) DO UPDATE SET request_id = excluded.request_id, source_id = excluded.source_id, title = excluded.title, viewed_at = excluded.viewed_at`, params: [accountId, input.url, input.requestId, input.sourceId, input.title, now, ...guardParams] },
      { sql: `DELETE FROM reading_history WHERE account_id = ? AND ${guard} AND url NOT IN
          (SELECT url FROM reading_history WHERE account_id = ? ORDER BY viewed_at DESC, url LIMIT 200)`, params: [accountId, ...guardParams, accountId] },
      { sql: `SELECT a.history_version, r.operation_id FROM accounts a LEFT JOIN account_history_requests r
          ON r.account_id = a.id AND r.request_id = ? WHERE a.id = ?`, params: [input.requestId, accountId] },
    ])
    const row = results[5].rows[0]
    if (!row) return "missing"
    if (row.history_version !== input.historyVersion) return "stale"
    return row.operation_id === operation ? "accepted" : "duplicate"
  }

  async deleteReading(accountId: string, url: string): Promise<number | null> {
    const results = await this.batch([
      { sql: "UPDATE accounts SET history_version = history_version + 1 WHERE id = ? RETURNING history_version", params: [accountId] },
      { sql: "DELETE FROM reading_history WHERE account_id = ? AND url = ?", params: [accountId, url] },
    ])
    return results[0].rows[0]?.history_version as number ?? null
  }

  async clearHistory(accountId: string): Promise<number | null> {
    const results = await this.batch([
      { sql: "UPDATE accounts SET history_version = history_version + 1 WHERE id = ? RETURNING history_version", params: [accountId] },
      { sql: "DELETE FROM reading_history WHERE account_id = ?", params: [accountId] },
    ])
    return results[0].rows[0]?.history_version as number ?? null
  }
}
