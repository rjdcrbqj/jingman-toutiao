import { createError } from "h3"
import { parseIntelligence } from "@shared/intelligence"
import type { IntelligenceSource } from "@shared/intelligence"

// Verified zero-price :free variants with JSON support on 2026-10-29.
export const freeModels = [
  "google/gemma-4-31b-it:free",
  "xingchen-agi/xing4.0-29b-a4b:free",
  "dots-studio/dots-3-note-preview:free",
  "nvidia/nemotron-3.5-super-vl:free",
] as const

export async function generateWithFallback(key: string, messages: { role: string, content: string }[], candidates: IntelligenceSource[], count = 6, requireDetails = false) {
  for (const model of freeModels) {
    let stage = "network"
    let status = 0
    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, temperature: 0.2, max_tokens: 6000, reasoning: { enabled: false }, response_format: { type: "json_object" }, messages }),
        signal: AbortSignal.timeout(30000),
      })
      status = response.status
      stage = "http"
      if ([401, 402, 403].includes(status)) throw createError({ statusCode: 503, message: "模型服务账户或密钥不可用，请联系站长" })
      if (status === 429) {
        const body = await response.text()
        if (/free-models-per-day|daily.*(?:limit|quota)|(?:limit|quota).*daily/i.test(body)) throw createError({ statusCode: 429, message: "OpenRouter 免费模型账户额度已用完，请等待平台额度恢复" })
      }
      if (!response.ok) throw new Error("provider unavailable")
      stage = "json"
      const data = await response.json() as { choices?: { finish_reason?: string, message?: { content?: unknown } }[] }
      if (data.choices?.[0]?.finish_reason === "length") {
        stage = "truncated"
        throw new Error("truncated")
      }
      const content = data.choices?.[0]?.message?.content
      if (typeof content !== "string" || content.length > 16000) throw new Error("invalid content")
      stage = "source-validation"
      const items = parseIntelligence(content, candidates, count)
      if (requireDetails && items.some(item => item.score === undefined || !["平台政策", "物流履约", "费用变化", "选品机会", "行业动态"].includes(item.category ?? "") || !item.scoreReason || !item.scope || !item.effectiveDate)) throw new Error("missing business details")
      return { items, model }
    } catch (error) {
      if (error && typeof error === "object" && "statusCode" in error) throw error
      // Only fixed metadata, never credentials, article/profile content or upstream bodies.
      console.warn("intelligence fallback", { model, stage, status })
    }
  }
  throw createError({ statusCode: 502, message: "已尝试多个免费模型，暂未获得有效日报，请稍后再试" })
}
