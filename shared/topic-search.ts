import type { NewsItem } from "./types"
import type { Topic } from "./topic"

export const searchProviders = {
  amz123: { id: "amz123", name: "AMZ123", label: "站内文章搜索" },
  wallstreetcn: { id: "wallstreetcn-news", name: "华尔街见闻", label: "站内文章搜索" },
  github: { id: "github-trending-today", name: "Github", label: "公开项目搜索" },
  baidu: { id: "baidu", name: "百度热搜", label: "百度资讯搜索" },
} as const
export type SearchPlatform = keyof typeof searchProviders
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
