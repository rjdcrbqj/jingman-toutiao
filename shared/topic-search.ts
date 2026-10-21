import type { NewsItem } from "./types"
import type { Topic } from "./topic"

export interface SearchRequest {
  platform: "baidu"
  q: string
  period: Topic["period"]
  sort: Topic["sort"]
}
export interface SearchReply {
  id: "baidu"
  status: "success" | "cache"
  items: NewsItem[]
  updatedTime: number
  notice?: string
}
