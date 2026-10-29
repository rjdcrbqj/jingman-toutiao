import type { SourceID, SourceResponse } from "@shared/types"

const prefix = "jingman:news-cache:v1:"
const maxAge = 24 * 60 * 60 * 1000

// Only public headlines are stored here; account and assistant data are excluded.
export function readNewsSnapshot(id: SourceID, now = Date.now()): SourceResponse | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(prefix + id) ?? "null")
    if (!value || !Number.isFinite(value.savedAt) || value.savedAt > now || now - value.savedAt > maxAge) return
    const data = value.data as SourceResponse
    if (data?.id !== id || !Number.isFinite(Number(data.updatedTime)) || !Array.isArray(data.items) || !data.items.length) return
    if (!data.items.every(item => item && typeof item.title === "string" && typeof item.url === "string" && (typeof item.id === "string" || typeof item.id === "number"))) return
    return { ...data, status: "cache" }
  } catch {
    // Private browsing, full storage, or an old/corrupt entry must not block news.
  }
}

export function writeNewsSnapshot(data: SourceResponse, now = Date.now()) {
  if (!data.items.length || data.stale) return
  try {
    localStorage.setItem(prefix + data.id, JSON.stringify({ savedAt: now, data: { ...data, items: data.items.slice(0, 100) } }))
  } catch {
    // The live response remains usable even when persistence is unavailable.
  }
}
