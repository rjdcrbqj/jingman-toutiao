export const amazonKeywordSource = "https://www.amz123.com/usatopkeywords"
export const amazonKeywordLimit = 1000

export interface AmazonKeywordRank {
  term: string
  rank: number
  previousRank: number | null
}
export interface AmazonKeywordSnapshot {
  updated: string
  rows: AmazonKeywordRank[]
  words: { word: string, count: number }[]
  stale?: boolean
}
