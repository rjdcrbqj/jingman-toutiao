// Local customization: never restore these source families during upstream sync.
export const retiredSourceFamilies = ["zhihu", "weibo", "douyin", "toutiao", "baidu", "bilibili", "thepaper", "ifeng", "tencent", "iqiyi", "douban", "tieba", "marketplacepulse", "xiaoyuzhou"] as const
export function isRetiredSource(value: unknown): boolean {
  return typeof value === "string" && retiredSourceFamilies.some(id => value === id || value.startsWith(`${id}-`))
}
export function withoutRetiredSources(value: unknown): unknown {
  return Array.isArray(value) ? value.filter(id => !isRetiredSource(id)) : value
}
