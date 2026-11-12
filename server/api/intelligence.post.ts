import process from "node:process"
import { createError, defineEventHandler, getHeader, readBody, setHeader } from "h3"
import { hottestPrioritySources } from "@shared/portal"
import { sources } from "@shared/sources"
import { intelligencePrompt, intelligenceTopics, sortIntelligence, validateCount, validateIntelligenceTopic, validateProfile } from "@shared/intelligence"
import type { IntelligenceItem, IntelligenceSource } from "@shared/intelligence"
import { enrichIntelligenceSource } from "../intelligence-content"
import { getCacheTable } from "../database/cache"
import { generateWithFallback } from "../intelligence-routing"

export default defineEventHandler(async (event) => {
  setHeader(event, "Cache-Control", "no-store")
  const origin = getHeader(event, "origin")
  try {
    if (!origin || new URL(origin).host !== getHeader(event, "host")) throw new Error("Invalid origin")
  } catch {
    throw createError({ statusCode: 403, message: "请求来源不正确" })
  }
  if (!getHeader(event, "content-type")?.toLowerCase().startsWith("application/json")) throw createError({ statusCode: 415, message: "请求格式不正确" })
  const key = process.env.OPENROUTER_API_KEY
  if (!key || new TextEncoder().encode(key).length < 32) throw createError({ statusCode: 503, message: "情报助手尚未配置，请联系站长" })
  let profile
  let count
  let topic
  try {
    const body = await readBody(event)
    profile = validateProfile(body)
    count = validateCount(body.count)
    topic = validateIntelligenceTopic(body.topic)
  } catch {
    throw createError({ statusCode: 400, message: "业务设置、情报专题或生成条数不正确" })
  }
  const { label, guidance } = intelligenceTopics[topic]
  const categories: readonly string[] = intelligenceTopics[topic].categories
  const matchesTopic = (item: IntelligenceItem) => !categories.length || categories.includes(item.category ?? "")
  const cache = await getCacheTable()
  if (!cache) throw createError({ statusCode: 503, message: "资讯缓存不可用" })
  const now = Date.now()
  const caches = (await cache.getEntire(hottestPrioritySources)).filter(c => now - c.updated < 7 * 86400000)
  const candidates: IntelligenceSource[] = []
  const seen = new Set<string>()
  for (const cacheRow of caches) {
    for (const item of cacheRow.items.slice(0, 18)) {
      try {
        const url = new URL(item.url)
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || seen.has(url.href) || typeof item.title !== "string") continue
        seen.add(url.href)
        const date = item.pubDate && Number.isFinite(new Date(item.pubDate).getTime()) ? new Date(item.pubDate).toISOString() : ""
        if (date && (Date.parse(date) > now + 300000 || Date.parse(date) < now - 7 * 86400000)) continue
        candidates.push({ id: String(candidates.length + 1), title: item.title.replace(/<[^>]*>/g, "").slice(0, 300), url: url.href, source: sources[cacheRow.id as keyof typeof sources]?.name ?? cacheRow.id, date })
      } catch { /* ignore invalid links */ }
    }
  }
  if (!candidates.length) throw createError({ statusCode: 503, message: "近期资讯暂不可用，请稍后再试" })
  const items: IntelligenceItem[] = []
  const models = new Set<string>()
  let remaining = candidates
  const target = Math.min(count, candidates.length)
  // Small batches avoid truncation without imposing a user usage quota.
  while (items.length < target && remaining.length) {
    const batchCount = Math.min(6, target - items.length)
    const prompt = intelligencePrompt.replaceAll("6条", `${batchCount}条`) + (guidance ? `\n本次只生成「${label}」专题，category 只能为 ${categories.join("、")}，排除无关资讯，不必凑数。${guidance}` : "")
    const result = await generateWithFallback(key, [{ role: "system", content: prompt }, { role: "user", content: JSON.stringify({ profile, alreadySelected: items.map(({ title, summary }) => ({ title, summary })), count: batchCount, articles: remaining.map(({ id, title, source, date }) => ({ id, title, source, date })) }) }], remaining, batchCount, true)
    models.add(result.model)
    // Read only selected articles, six at a time; never send credentials upstream.
    const selected = result.items.filter(matchesTopic)
    const enriched = await Promise.all(selected.map(enrichIntelligenceSource))
    if (enriched.some(item => item.evidence === "excerpt")) {
      try {
        const refined = await generateWithFallback(key, [{ role: "system", content: prompt }, { role: "user", content: JSON.stringify({ profile, count: batchCount, articles: enriched }) }], enriched, batchCount, true)
        models.add(refined.model)
        const originalById = new Map(result.items.map(item => [item.id, item]))
        items.push(...refined.items.filter(matchesTopic).map((item) => {
          const related = [...(item.relatedSources ?? []), ...(originalById.get(item.id)?.relatedSources ?? []), ...(item.relatedSources ?? []).flatMap(source => originalById.get(source.id)?.relatedSources ?? [])]
          return { ...item, relatedSources: [...new Map(related.map(source => [source.id, source])).values()] }
        }))
      } catch {
        items.push(...selected)
      }
    } else {
      items.push(...selected)
    }
    const used = new Set([...items, ...result.items].flatMap(item => [item.id, ...(item.relatedSources ?? []).map(source => source.id)]))
    remaining = remaining.filter(item => !used.has(item.id))
    if (!result.items.length) break
  }
  return { contentVersion: 3, generatedAt: now, requestedCount: count, items: sortIntelligence(items), model: [...models].join(", "), sources: caches.map(c => c.id), notice: "已尝试读取入选资讯正文节选；逐条标明依据，评分与影响为模型判断，请核对原文。" }
})
