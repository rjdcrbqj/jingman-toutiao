export const amazonKeywordSource = "https://www.amz123.com/usatopkeywords"
export const amazonKeywordLimit = 1000
export const weeklyKeywordLimit = 9600
export const weeklyKeywordRanges = [[1, 9600], [10001, 18600], [50001, 58600]] as const
export const weeklyKeywordPrefix = "amazon:amz123-keywords:archive:"
export const weeklyKeywordHead = "amazon:amz123-keywords:current"

export interface AmazonKeywordRank {
  term: string
  translation?: string
  rank: number
  previousRank: number | null
}
export interface AmazonKeywordSnapshot {
  updated: string
  rows: AmazonKeywordRank[]
  words: { word: string, count: number }[]
  stale?: boolean
  digestSize?: number
}

const stopWords = new Set("a an and are as at be by de del en for from in is la las los of on or para the to vs with without y".split(" "))

export function keywordWordCounts(rows: AmazonKeywordRank[]) {
  const counts = new Map<string, number>()
  for (const { term } of rows) {
    const tokens = term.normalize("NFKC").toLowerCase().match(/\p{Script=Latin}{2,}/gu) ?? []
    for (const word of new Set(tokens)) {
      if (!stopWords.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }
  const words = [...counts].filter(([, count]) => count > 1).sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, "en")).slice(0, 5).map(([word, count]) => ({ word, count }))
  return words
}
