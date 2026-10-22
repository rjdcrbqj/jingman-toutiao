export const researchCategories = [
  { id: "rankings", label: "平台榜单", description: "从销量、新品与上升趋势发现选品机会", icon: "i-ph:chart-bar" },
  { id: "market", label: "市场与选品", description: "研究关键词趋势、市场需求与竞争", icon: "i-ph:magnifying-glass" },
  { id: "demand", label: "需求与促销", description: "观察买家愿望清单和平台促销商品", icon: "i-ph:tag" },
  { id: "crowdfunding", label: "众筹灵感", description: "从创新项目中发现产品方向", icon: "i-ph:lightbulb" },
] as const

export type ResearchCategory = typeof researchCategories[number]["id"]
export interface ResearchLink {
  id: string
  label: string
  url: string
  description: string
  category: ResearchCategory
  badge: string
  color: string
  keywords: string
  country?: string
}

export const researchLinks: ResearchLink[] = [
  { id: "sellersprite", label: "卖家精灵", url: "https://www.sellersprite.com/", description: "选品、市场分析与竞品调研；部分功能需付费", category: "market", badge: "S", color: "#ff8a20", keywords: "SellerSprite 亚马逊 Amazon 选品 数据" },
  { id: "amazon-new", label: "美亚新品榜", url: "https://www.amazon.com/gp/new-releases", description: "美国亚马逊新品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "us", keywords: "美国 US USA Amazon New Releases" },
  { id: "amazon-sales", label: "美亚销售榜", url: "https://www.amazon.com/gp/bestsellers", description: "美国亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "us", keywords: "美国 US USA Amazon Best Sellers 销量" },
  { id: "amazon-movers", label: "美亚飙升榜", url: "https://www.amazon.com/gp/movers-and-shakers", description: "美国亚马逊销售排名上升榜", category: "rankings", badge: "a", color: "#ff9900", country: "us", keywords: "美国 US USA Amazon Movers Shakers 趋势" },
  { id: "temu", label: "Temu Bestsellers", url: "https://www.temu.com/channel/best-sellers.html", description: "查看Temu畅销商品，地区在原站选择", category: "rankings", badge: "T", color: "#fb7025", keywords: "Temu 畅销 销量 热卖 全球" },
  { id: "google-trends", label: "谷歌趋势", url: "https://trends.google.com/", description: "查看关键词搜索热度及其变化趋势", category: "market", badge: "G", color: "#4285f4", keywords: "Google Trends 关键词 趋势 全球" },
  { id: "amazon-uk", label: "英亚销售榜", url: "https://www.amazon.co.uk/gp/bestsellers", description: "英国亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "gb", keywords: "英国 UK GB Britain Amazon Best Sellers" },
  { id: "amazon-de", label: "德亚销售榜", url: "https://www.amazon.de/gp/bestsellers", description: "德国亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "de", keywords: "德国 DE Germany Amazon Best Sellers" },
  { id: "amazon-fr", label: "法国销售榜", url: "https://www.amazon.fr/gp/bestsellers", description: "法国亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "fr", keywords: "法国 FR France Amazon Best Sellers" },
  { id: "amazon-jp", label: "日亚销售榜", url: "https://www.amazon.co.jp/gp/bestsellers", description: "日本亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "jp", keywords: "日本 JP Japan Amazon Best Sellers" },
  { id: "amazon-ca", label: "加拿大销售榜", url: "https://www.amazon.ca/gp/bestsellers", description: "加拿大亚马逊畅销商品排行榜", category: "rankings", badge: "a", color: "#ff9900", country: "ca", keywords: "加拿大 CA Canada Amazon Best Sellers" },
  { id: "walmart", label: "Walmart Bestsellers", url: "https://www.walmart.com/shop/best-sellers", description: "沃尔玛美国站畅销商品", category: "rankings", badge: "✳", color: "#439fff", country: "us", keywords: "美国 US USA 沃尔玛 Walmart 销量" },
  { id: "google-market", label: "谷歌商机洞察", url: "https://marketfinder.thinkwithgoogle.com/intl/en_us/", description: "识别潜在目标市场，了解市场与出海信息", category: "market", badge: "G", color: "#4285f4", keywords: "Google Market Finder 全球 市场 需求" },
  { id: "amazon-wishes", label: "Most Wished For", url: "https://www.amazon.com/gp/most-wished-for/", description: "美国亚马逊买家愿望清单", category: "demand", badge: "a", color: "#ff9900", country: "us", keywords: "美国 US USA Amazon 心愿 需求" },
  { id: "amazon-deals", label: "Today's Deals", url: "https://www.amazon.com/gp/goldbox", description: "美国亚马逊每日促销商品", category: "demand", badge: "a", color: "#ff9900", country: "us", keywords: "美国 US USA Amazon 折扣 优惠" },
  { id: "ebay-deals", label: "eBay Daily", url: "https://www.ebay.com/deals", description: "eBay平台优惠与促销商品", category: "demand", badge: "e", color: "#668cff", keywords: "eBay 每日 折扣 优惠 Deals" },
  { id: "indiegogo", label: "Indiegogo", url: "https://www.indiegogo.com/", description: "探索创新产品与众筹项目", category: "crowdfunding", badge: "GO", color: "#ff408b", keywords: "众筹 创新 产品 灵感 全球" },
  { id: "kickstarter", label: "Kickstarter", url: "https://www.kickstarter.com/", description: "发现创意项目、设计与产品灵感", category: "crowdfunding", badge: "K", color: "#29c98f", keywords: "众筹 创意 产品 灵感 全球" },
]

export function filterResearchLinks(category: ResearchCategory | "all", query: string): ResearchLink[] {
  const tokens = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)
  return researchLinks.filter((link) => {
    if (category !== "all" && link.category !== category) return false
    const text = `${link.label} ${link.description} ${link.keywords}`.toLowerCase()
    return tokens.every(token => /^[a-z]{1,3}$/.test(token) ? text.split(/[^a-z]+/).includes(token) : text.includes(token))
  })
}
