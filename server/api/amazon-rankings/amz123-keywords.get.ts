import { createError, defineEventHandler, getQuery, setHeader } from "h3"
import { weeklyKeywordHead, weeklyKeywordPrefix } from "@shared/amazon-keywords"
import type { AmazonKeywordRank, AmazonKeywordSnapshot } from "@shared/amazon-keywords"
import { fetchAmazonKeywords } from "../../amazon-keywords"
import { getCacheTable } from "../../database/cache"

const cacheKey = "amazon:amz123-keywords:us:v1"
const refreshInterval = 6 * 60 * 60 * 1000

export default defineEventHandler(async (event) => {
  const cache = await getCacheTable()
  const db = cache ? useDatabase() : undefined
  const period = getQuery(event).period
  if (period !== undefined && (typeof period !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(period))) {
    throw createError({ statusCode: 400, statusMessage: "Invalid AMZ123 source timestamp" })
  }
  const archiveKey = period ? weeklyKeywordPrefix + period : weeklyKeywordHead
  const archiveRow = await db?.prepare("SELECT data FROM cache WHERE id = ?").get(archiveKey) as { data: string } | undefined
  if (archiveRow && db) {
    const { archive, parts, total, ...snapshot } = JSON.parse(archiveRow.data) as Omit<AmazonKeywordSnapshot, "rows"> & { archive: string, parts: number, total: number }
    const result = await db.prepare("SELECT data FROM cache WHERE id LIKE ? ORDER BY CAST(substr(id, ?) AS INTEGER)")
      .all(`${archive}:%`, archive.length + 2) as { data: string }[] | { results: { data: string }[] }
    const chunkRows = Array.isArray(result) ? result : result.results
    const rows = chunkRows.flatMap(chunk => JSON.parse(chunk.data) as AmazonKeywordRank[])
    if (chunkRows.length !== parts || rows.length !== total)
      throw createError({ statusCode: 503, statusMessage: "AMZ123 archive incomplete" })
    setHeader(event, "Cache-Control", "public, max-age=300")
    return { ...snapshot, rows }
  }
  if (period) throw createError({ statusCode: 404, statusMessage: "AMZ123 archive not found" })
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
