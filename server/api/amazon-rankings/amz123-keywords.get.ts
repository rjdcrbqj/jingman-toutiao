import { createError, defineEventHandler, setHeader } from "h3"
import type { AmazonKeywordSnapshot } from "@shared/amazon-keywords"
import { fetchAmazonKeywords } from "../../amazon-keywords"
import { getCacheTable } from "../../database/cache"

const cacheKey = "amazon:amz123-keywords:us:v1"
const refreshInterval = 6 * 60 * 60 * 1000

export default defineEventHandler(async (event) => {
  const cache = await getCacheTable()
  const db = cache ? useDatabase() : undefined
  const stored = await db?.prepare("SELECT data, updated FROM cache WHERE id = ?").get(cacheKey) as { data: string, updated: number } | undefined
  const previous = stored ? JSON.parse(stored.data) as AmazonKeywordSnapshot : undefined
  const now = Date.now()
  setHeader(event, "Cache-Control", "public, max-age=300")
  if (stored && previous && now - stored.updated < refreshInterval) return previous
  try {
    const current = await fetchAmazonKeywords()
    if (previous && current.updated < previous.updated) return previous
    await db?.prepare("INSERT INTO cache (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated WHERE cache.updated < excluded.updated")
      .run(cacheKey, JSON.stringify(current), now)
    return current
  } catch {
    if (!previous) throw createError({ statusCode: 503, statusMessage: "AMZ123 keyword ranking temporarily unavailable" })
    const stale = { ...previous, stale: true }
    await db?.prepare("UPDATE cache SET data = ?, updated = ? WHERE id = ? AND updated = ?")
      .run(JSON.stringify(stale), now - refreshInterval + 10 * 60 * 1000, cacheKey, stored?.updated)
    return stale
  }
})
