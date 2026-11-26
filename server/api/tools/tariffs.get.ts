import { createError, defineEventHandler, getQuery, setHeader } from "h3"
import { tariffMarkets, tariffProducts } from "@shared/tariffs"
import type { TariffMarket, TariffProduct, TariffReading, TariffSnapshot } from "@shared/tariffs"
import { getCacheTable } from "../../database/cache"
import { fetchTariffDetails, fetchUsChapterRates, mergeTariffRates } from "../../tariffs"

export default defineEventHandler(async (event) => {
  const market = getQuery(event).market ?? "US"
  if (typeof market !== "string" || !Object.hasOwn(tariffMarkets, market)) throw createError({ statusCode: 400, message: "请选择有效的进口市场" })
  const marketId = market as TariffMarket
  const cache = await getCacheTable()
  const db = cache ? useDatabase() : undefined
  const key = `tools:tariffs:v1:${market}`
  setHeader(event, "Cache-Control", "public, max-age=60")

  async function read() {
    const row = await db?.prepare("SELECT data FROM cache WHERE id = ?").get(key) as { data: string } | undefined
    return row ? JSON.parse(row.data) as TariffSnapshot : undefined
  }

  const previous = await read()
  const now = Date.now()
  const ttl = previous?.rows.some(row => row.stale || row.measuresStale) ? 300_000 : 900_000
  if (previous && tariffProducts.every(product => previous.rows.some(row => row.id === product.id && row.measuresStale !== undefined)) && now - previous.attemptedAt < ttl) return previous

  const rates: Partial<Record<TariffProduct["id"], TariffReading>> = {}
  const usChapterRates = marketId === "US" ? fetchUsChapterRates() : undefined
  await Promise.all(tariffProducts.map(async (product) => {
    try {
      rates[product.id] = await fetchTariffDetails(marketId, product, fetch, usChapterRates)
    } catch {
      // Another product can still be checked and the last verified row remains available.
    }
  }))

  const snapshot = mergeTariffRates(marketId, previous, rates, Date.now())
  if (!db) return snapshot
  if (previous) {
    const saved = await db.prepare("UPDATE cache SET data = ?, updated = ? WHERE id = ? AND updated = ? RETURNING id")
      .get(JSON.stringify(snapshot), snapshot.attemptedAt, key, previous.attemptedAt)
    if (!saved) return await read() ?? snapshot
  } else {
    const saved = await db.prepare("INSERT INTO cache (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id")
      .get(key, JSON.stringify(snapshot), snapshot.attemptedAt)
    if (!saved) return await read() ?? snapshot
  }
  return snapshot
})
