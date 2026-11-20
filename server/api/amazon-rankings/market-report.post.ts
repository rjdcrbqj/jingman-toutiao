import process from "node:process"
import { gunzipSync } from "fflate"
import { createError, defineEventHandler, getHeader, readBody } from "h3"
import { categoryNodes, renderMarketReport } from "@shared/amazon-market-report"
import type { CategoryBoard } from "@shared/amazon-market-report"
import { accountNoStore, hmacDigest, sha256 } from "../../account/security"
import { analyzeMarket, fetchMarketEvidence, sorftimeErrorDetails } from "../../amazon-market-research"

import { createWebSearchStore, dailySearchLimit } from "../../search/web-search"

const dayMs = 86_400_000
const shanghaiOffsetMs = 28_800_000
const tenMinutesMs = 600_000

interface ReportReply {
  markdown: string
  generatedDay: string
  analysisAvailable: boolean
}

export default defineEventHandler(async (event) => {
  accountNoStore(event)
  const origin = getHeader(event, "origin")
  const host = getHeader(event, "host")
  if ((origin !== `https://${host}` && !(host?.startsWith("localhost:") && origin === `http://${host}`)) || getHeader(event, "sec-fetch-site") === "cross-site")
    throw createError({ statusCode: 403, message: "请求来源无效" })

  const authorization = process.env.SORFTIME_MCP_AUTHORIZATION?.trim()
  if (!authorization) throw createError({ statusCode: 503, message: "网站尚未配置 Sorftime 授权" })
  if (!getHeader(event, "content-type")?.toLowerCase().startsWith("application/json"))
    throw createError({ statusCode: 415, message: "请求格式不正确" })
  const input = await readBody(event)
  const { snapshot, board, path, node } = input ?? {}
  if (typeof snapshot !== "string" || !/^[0-9a-f]{24}$/.test(snapshot)
    || (board !== "best" && board !== "new")
    || typeof path !== "string" || path.length > 450
    || typeof node !== "string" || !/^\d{1,20}$/.test(node)) {
    throw createError({ statusCode: 400, message: "请选择有效的 Amazon 三级类目" })
  }

  const db = useDatabase()
  const snapshotRow = await db.prepare("SELECT day, best_name FROM amazon_rankings_snapshots WHERE id = ?").get(snapshot) as { day: string, best_name: string } | undefined
  if (!snapshotRow?.best_name.startsWith("Amazon美国站家居三级类目"))
    throw createError({ statusCode: 404, message: "该日期没有三级类目榜单快照" })
  const chunks = await db.prepare("SELECT part, data FROM amazon_rankings_parts WHERE snapshot = ? AND name = ? ORDER BY part").all(snapshot, `${board}.json`) as { part: number, data: ArrayBuffer | number[] }[]
  if (!chunks.length || chunks.some((chunk, index) => chunk.part !== index)) throw createError({ statusCode: 502, message: "榜单快照不完整" })
  const parts = chunks.map(chunk => chunk.data instanceof ArrayBuffer ? new Uint8Array(chunk.data) : Uint8Array.from(chunk.data))
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  const data = JSON.parse(new TextDecoder().decode(gunzipSync(bytes))) as CategoryBoard
  const category = categoryNodes(data).find(item => item.path === path && item.node === node)
  if (!category) throw createError({ statusCode: 404, message: "该三级类目不在当前榜单中" })
  const boardColumn = data.columns.indexOf("官网榜单")
  const nodeColumn = data.columns.indexOf("类目ID")
  const rawUrl = data.rows.find(row => row[0] === path && String(row[nodeColumn]) === node)?.[boardColumn]
  const sources = typeof rawUrl === "string" && /^https:\/\/www\.amazon\.com\/[\w/%-]+$/.test(rawUrl)
    ? [{ label: "Amazon 所选三级类目官方原榜", url: rawUrl }]
    : []
  const now = Date.now()
  const cacheId = `amazon-market:v1:${await sha256(JSON.stringify(category))}`
  const row = await db.prepare("SELECT data, updated FROM cache WHERE id = ?").get(cacheId) as { data: string, updated: number } | undefined
  if (row && now - row.updated < dayMs) {
    const cached = JSON.parse(row.data) as ReportReply
    if (cached.analysisAvailable || now - row.updated < tenMinutesMs) return cached
  }

  const dailyLimit = dailySearchLimit(process.env.AMAZON_MARKET_REPORT_DAILY_LIMIT?.trim() || "250")
  if (!dailyLimit) throw createError({ statusCode: 503, message: "市场调研暂不可用，请稍后再试" })
  const { takeQuota } = createWebSearchStore(db)
  const leaseKey = `${cacheId}:lock`
  const leaseExpiresAt = now + 120_000
  if (!await takeQuota(leaseKey, now, 1, leaseExpiresAt))
    throw createError({ statusCode: 409, message: "该类目的报告正在生成，请稍后重试" })
  try {
    // A concurrent request may have finished just before this request acquired the lease.
    const fresh = await db.prepare("SELECT data, updated FROM cache WHERE id = ?").get(cacheId) as { data: string, updated: number } | undefined
    if (fresh && fresh.updated !== row?.updated && now - fresh.updated < tenMinutesMs) return JSON.parse(fresh.data) as ReportReply

    const client = getHeader(event, "cf-connecting-ip") ?? "local"
    const day = Math.floor((now + shanghaiOffsetMs) / dayMs)
    const secret = await hmacDigest(authorization, "jingman-market-report-client-key:v1")
    const personal = await hmacDigest(secret, `amazon-market:client:${client}:${Math.floor(now / tenMinutesMs)}`)
    const global = `amazon-market:daily:${day}`
    if (!await takeQuota(personal, now, 10, now + tenMinutesMs) || !await takeQuota(global, now, dailyLimit, (day + 1) * dayMs - shanghaiOffsetMs))
      throw createError({ statusCode: 429, message: "新报告生成次数暂达上限，已生成的报告仍可查看" })
    const generatedDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
    let datasets
    try {
      datasets = await fetchMarketEvidence(category, authorization)
    } catch (error) {
      console.warn("Amazon market report data unavailable", sorftimeErrorDetails(error))
      throw createError({ statusCode: 502, message: "Sorftime 未返回有效类目样本，请检查授权、额度或类目覆盖" })
    }
    const evidence = { category, snapshotDay: snapshotRow.day, generatedDay, sources, ...datasets }
    const key = process.env.OPENROUTER_API_KEY?.trim()
    const analysis = key ? await analyzeMarket(evidence, key, process.env.AMAZON_MARKET_REPORT_MODEL?.trim() || undefined).catch(() => undefined) : undefined
    const reply: ReportReply = { markdown: renderMarketReport(evidence, analysis), generatedDay, analysisAvailable: !!analysis }
    await db.prepare("INSERT OR REPLACE INTO cache (id, data, updated) VALUES (?, ?, ?)").run(cacheId, JSON.stringify(reply), Date.now())
    return reply
  } finally {
    await db.prepare("DELETE FROM topic_search_limits WHERE key = ? AND expires_at = ?").run(leaseKey, leaseExpiresAt)
  }
})
