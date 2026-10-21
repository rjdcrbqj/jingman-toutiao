import type { NewsItem } from "@shared/types"
import * as cheerio from "cheerio"

interface PublicPodcast {
  pid?: unknown
  title?: unknown
  episodes?: unknown
}

export function parsePodcastItems(html: string, expectedPid: string): NewsItem[] {
  let podcast: PublicPodcast | undefined
  try {
    const $ = cheerio.load(html)
    podcast = JSON.parse($("#__NEXT_DATA__").text())?.props?.pageProps?.podcast
  } catch {
    throw new Error("小宇宙节目页格式已变化或暂不可用")
  }
  if (!podcast || podcast.pid !== expectedPid || typeof podcast.title !== "string" || !podcast.title.trim() || !Array.isArray(podcast.episodes)) {
    throw new Error("小宇宙节目页未返回指定节目")
  }
  const seen = new Set<string>()
  const items: NewsItem[] = []
  for (const raw of podcast.episodes) {
    if (!raw || typeof raw !== "object") continue
    const e = raw as Record<string, unknown>
    if (typeof e.eid !== "string" || !/^[a-f\d]{24}$/.test(e.eid) || e.pid !== expectedPid || seen.has(e.eid)) continue
    if (typeof e.title !== "string" || !e.title.trim() || typeof e.pubDate !== "string") continue
    const published = Date.parse(e.pubDate)
    if (!Number.isFinite(published) || published <= 0) continue
    seen.add(e.eid)
    items.push({
      id: e.eid,
      title: e.title.replace(/\s+/g, " ").trim(),
      url: `https://www.xiaoyuzhoufm.com/episode/${e.eid}`,
      pubDate: published,
      extra: { hover: `节目：${podcast.title.trim()}` },
    })
  }
  if (!items.length) throw new Error("小宇宙节目页未返回有效公开单集")
  return items.sort((a, b) => Number(b.pubDate) - Number(a.pubDate))
}

export async function loadPodcastItems(ids: readonly string[], fetchHtml: (url: string) => Promise<string>): Promise<NewsItem[]> {
  const groups = await Promise.all(ids.map(async id => parsePodcastItems(await fetchHtml(`https://www.xiaoyuzhoufm.com/podcast/${id}`), id)))
  return [...new Map(groups.flat().map(item => [item.id, item])).values()]
    .sort((a, b) => Number(b.pubDate) - Number(a.pubDate))
    .slice(0, 30)
}
