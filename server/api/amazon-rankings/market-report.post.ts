import { timingSafeEqual } from "node:crypto"
import process from "node:process"
import { gunzipSync } from "fflate"
import { createError, defineEventHandler, getHeader, readBody } from "h3"
import { categoryNodes, renderMarketReport } from "@shared/amazon-market-report"
import type { CategoryBoard } from "@shared/amazon-market-report"
import { accountNoStore, assertSameOrigin, sha256 } from "../../account/security"
import { requireAccount } from "../../account/session"
import { analyzeMarket, fetchMarketEvidence, sorftimeErrorDetails } from "../../amazon-market-research"

const generating = new Set<string>()

export default defineEventHandler(async (event) => {
  const accessHash = process.env.AMAZON_MARKET_REPORT_ACCESS_HASH?.trim()
  let requester: string
  if (accessHash && /^[a-f0-9]{64}$/.test(accessHash)) {
    accountNoStore(event)
    const origin = getHeader(event, "origin")
    const host = getHeader(event, "host")
    if ((origin !== `https://${host}` && !(host?.startsWith("localhost:") && origin === `http://${host}`)) || getHeader(event, "sec-fetch-site") === "cross-site")
      throw createError({ statusCode: 403, message: "请求来源无效" })
    const code = getHeader(event, "x-market-report-access")?.trim()
    const encoder = new TextEncoder()
    if (!code || !/^[\w-]{22,64}$/.test(code) || !timingSafeEqual(encoder.encode(await sha256(code)), encoder.encode(accessHash)))
      throw createError({ statusCode: 401, message: "请输入深度报告访问码", data: { code: "MARKET_REPORT_ACCESS_REQUIRED" } })
    requester = "market-report-access"
  } else {
    assertSameOrigin(event)
    const account = await requireAccount(event)
    const allowed = process.env.AMAZON_MARKET_REPORT_ACCOUNTS?.split(",").map(id => id.trim())
    if (!allowed?.includes(account.id)) throw createError({ statusCode: 403, message: "当前账号未开通深度市场调研" })
    requester = account.id
  }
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

  if (generating.has(requester)) throw createError({ statusCode: 409, message: "已有报告正在生成，请稍后再试" })
  generating.add(requester)
  try {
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
    return { markdown: renderMarketReport(evidence, analysis), generatedDay, analysisAvailable: !!analysis }
  } finally {
    generating.delete(requester)
  }
})
