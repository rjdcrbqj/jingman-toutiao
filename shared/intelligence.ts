export interface IntelligenceProfile {
  platforms: string[]
  countries: string[]
  products: string
  topics: string
}

export interface IntelligenceSource {
  id: string
  title: string
  url: string
  source: string
  date: string
}

export interface IntelligenceItem extends IntelligenceSource {
  summary: string
  action: string
  relevance: string
}

export function validateProfile(value: unknown): IntelligenceProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("设置格式不正确")
  const p = value as Record<string, unknown>
  const list = (v: unknown) => {
    if (!Array.isArray(v) || v.length > 12 || v.some(x => typeof x !== "string" || !x.trim() || x.length > 30)) throw new Error("筛选设置不正确")
    return [...new Set(v.map(x => x.trim()))] as string[]
  }
  const field = (v: unknown) => {
    if (typeof v !== "string" || v.length > 200) throw new Error("输入内容过长")
    return v.trim()
  }
  return { platforms: list(p.platforms), countries: list(p.countries), products: field(p.products), topics: field(p.topics) }
}

export function parseIntelligence(raw: string, sources: IntelligenceSource[]): IntelligenceItem[] {
  const data: unknown = JSON.parse(raw.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, ""))
  if (!data || typeof data !== "object" || !Array.isArray((data as { items?: unknown }).items)) throw new Error("日报格式不正确")
  const byId = new Map(sources.map(s => [s.id, s]))
  const seen = new Set<string>()
  const result: IntelligenceItem[] = []
  for (const item of (data as { items: unknown[] }).items) {
    if (!item || typeof item !== "object") continue
    const v = item as Record<string, unknown>
    if (typeof v.id !== "string" || seen.has(v.id) || !byId.has(v.id)) continue
    if (![v.summary, v.action, v.relevance].every(x => typeof x === "string" && !!x.trim() && x.length <= 300)) continue
    seen.add(v.id)
    result.push({ ...byId.get(v.id)!, summary: (v.summary as string).trim(), action: (v.action as string).trim(), relevance: (v.relevance as string).trim() })
    if (result.length === 6) break
  }
  if ((data as { items: unknown[] }).items.length && !result.length) throw new Error("日报未能匹配有效来源")
  return result
}
