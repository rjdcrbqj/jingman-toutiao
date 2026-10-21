import type { NewsItem } from "./types"
import type { Topic } from "./topic"

export interface SearchRequest {
  platform: "baidu" | "github"
  q: string
  period: Topic["period"]
  sort: Topic["sort"]
}
export interface SearchReply {
  id: "baidu" | "github-trending-today"
  status: "success" | "cache"
  items: NewsItem[]
  updatedTime: number
  notice?: string
}
