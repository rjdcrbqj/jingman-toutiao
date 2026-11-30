import { weeklyKeywordHead, weeklyKeywordPrefix } from "../shared/amazon-keywords"
import { verifyWeeklyKeywordPages } from "../server/amazon-keyword-archive"

interface Statement {
  bind: (...values: (string | number)[]) => Statement
  first: <T>() => Promise<T | null>
}
interface Env {
  AMZ123_FEED_URL?: string
  AMZ123_FEED_TOKEN?: string
  NEWSNOW_DB: {
    prepare: (sql: string) => Statement
    batch: (statements: Statement[]) => Promise<unknown>
  }
}

export default {
  async scheduled(_event: unknown, env: Env) {
    if (!env.AMZ123_FEED_URL || !env.AMZ123_FEED_TOKEN) {
      console.warn("AMZ123 weekly sync awaits an authorized bilingual feed")
      return
    }
    const url = new URL(env.AMZ123_FEED_URL)
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("AMZ123 feed requires HTTPS")
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${env.AMZ123_FEED_TOKEN}`, Accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    })
    if (!response.ok) throw new Error(`AMZ123 feed returned HTTP ${response.status}`)
    const { rows, ...metadata } = verifyWeeklyKeywordPages(await response.json() as Parameters<typeof verifyWeeklyKeywordPages>[0])
    const read = await env.NEWSNOW_DB.prepare("SELECT data FROM cache WHERE id = ?").bind(weeklyKeywordHead).first<{ data: string }>()
    if (read && (JSON.parse(read.data).updated as string) >= metadata.updated) return

    const updated = Date.parse(`${metadata.updated.replace(" ", "T")}+08:00`)
    const archive = weeklyKeywordPrefix + metadata.updated
    const parts = []
    for (let i = 0; i < rows.length; i += 1000) parts.push(rows.slice(i, i + 1000))
    const insert = "INSERT INTO cache (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING"
    const promote = "INSERT INTO cache (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated WHERE cache.updated < excluded.updated"
    const pointer = JSON.stringify({ ...metadata, archive, parts: parts.length, total: rows.length })
    await env.NEWSNOW_DB.batch([
      ...parts.map((part, index) => env.NEWSNOW_DB.prepare(insert).bind(`${archive}:${index}`, JSON.stringify(part), updated)),
      env.NEWSNOW_DB.prepare(insert).bind(archive, pointer, updated),
      env.NEWSNOW_DB.prepare(promote).bind(weeklyKeywordHead, pointer, updated),
    ])
    console.log(`Archived ${rows.length} AMZ123 rankings from ${metadata.updated}`)
  },
}
