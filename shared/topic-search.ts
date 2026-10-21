import type { NewsItem } from "./types"
import type { Topic } from "./topic"

export const searchProviders = {
  amz123: { id: "amz123", name: "AMZ123", label: "站内文章搜索" },
  wallstreetcn: { id: "wallstreetcn-news", name: "华尔街见闻", label: "站内文章搜索" },
  github: { id: "github-trending-today", name: "Github", label: "公开项目搜索" },
  baidu: { id: "baidu", name: "百度热搜", label: "网页搜索 · RSSHub" },
  weibo: { id: "weibo", name: "微博", label: "关键词搜索 · RSSHub" },
  tieba: { id: "tieba", name: "百度贴吧", label: "帖子搜索 · RSSHub" },
} as const
export type SearchPlatform = keyof typeof searchProviders
export type RSSHubPlatform = "baidu" | "weibo" | "tieba"
export function isRSSHubPlatform(platform: SearchPlatform): platform is RSSHubPlatform {
  return ["baidu", "weibo", "tieba"].includes(platform)
}
export interface SearchRequest {
  platform: SearchPlatform
  q: string
  period: Topic["period"]
  sort: Topic["sort"]
}
export interface SearchReply {
  id: (typeof searchProviders)[SearchPlatform]["id"]
  status: "success" | "cache"
  items: NewsItem[]
  updatedTime: number
  notice?: string
}
