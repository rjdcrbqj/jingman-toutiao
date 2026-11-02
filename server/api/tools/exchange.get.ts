import { createError, defineEventHandler, getQuery, setHeader } from "h3"
import type { BankQuote, ExchangeSnapshot, ReferenceRates } from "@shared/exchange"
import { cachedExchange, fetchBankQuotes, fetchReferenceRates } from "../../exchange"
import { getCacheTable } from "../../database/cache"

export default defineEventHandler(async (event) => {
  const kind = getQuery(event).kind ?? "bank"
  if (kind !== "bank" && kind !== "reference") throw createError({ statusCode: 400, message: "未知汇率类型" })
  const key = `tools:exchange:v1:${kind}`
  // Reuse the existing cache table, with a separate namespace from news feeds.
  const ready = await getCacheTable()
  const db = ready ? useDatabase() : undefined
  try {
    const value = await cachedExchange<BankQuote[] | ReferenceRates>({
      ttl: kind === "bank" ? 300000 : 3600000,
      fetch: kind === "bank" ? fetchBankQuotes : fetchReferenceRates,
      read: async () => {
        const row = await db?.prepare("SELECT data FROM cache WHERE id = ?").get(key) as { data: string } | undefined
        return row ? JSON.parse(row.data) as ExchangeSnapshot<BankQuote[] | ReferenceRates> : undefined
      },
      write: async (snapshot) => {
        await db?.prepare("INSERT OR REPLACE INTO cache (id, data, updated) VALUES (?, ?, ?)").run(key, JSON.stringify(snapshot), snapshot.fetchedAt)
      },
    })
    setHeader(event, "Cache-Control", value.stale ? "no-store" : "public, max-age=60")
    return value
  } catch {
    setHeader(event, "Cache-Control", "no-store")
    throw createError({ statusCode: 502, message: "汇率来源暂时不可用，请稍后重试或查看银行官网" })
  }
})
