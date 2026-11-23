export interface MarketReportReply {
  markdown: string
  generatedDay: string
  analysisAvailable: boolean
}

export function staleMarketReport(report: MarketReportReply, quota = true) {
  const explanation = quota ? "Sorftime 调用额度已用完" : "Sorftime 暂时无法提供新数据"
  const notice = `${explanation}。以下为 ${report.generatedDay} 生成的历史报告，请留意数据日期。`
  return { ...report, notice, markdown: report.markdown.replace("\n", `\n\n${notice}\n`) }
}

export interface CategoryNode {
  path: string
  node: string
}

export interface CategoryBoard {
  columns: string[]
  rows: (string | number | null)[][]
}

export function categoryNodes(board: CategoryBoard): CategoryNode[] {
  const pathColumn = board.columns.indexOf("完整类目路径")
  const nodeColumn = board.columns.indexOf("类目ID")
  if (pathColumn < 0 || nodeColumn < 0) return []
  const options = new Map<string, CategoryNode>()
  for (const row of board.rows) {
    const path = String(row[pathColumn] ?? "")
    const node = String(row[nodeColumn] ?? "")
    if (/^\d{1,20}$/.test(node) && path.split(" → ").filter(Boolean).length === 3)
      options.set(JSON.stringify([path, node]), { path, node })
  }
  return [...options.values()]
}

type DataRow = Record<string, unknown>
export interface ReviewSample {
  asin: string
  reviews: DataRow[]
}

export interface MarketEvidence {
  category: CategoryNode
  snapshotDay: string
  generatedDay: string
  sources: { label: string, url: string }[]
  stats: DataRow
  products: DataRow[]
  trend: unknown[]
  keywords: DataRow[]
  reviews: ReviewSample[]
}

const numberFmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 })
const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const bands = [
  { limit: 15, label: "< $15" },
  { limit: 25, label: "$15–24.99" },
  { limit: 50, label: "$25–49.99" },
  { limit: 100, label: "$50–99.99" },
  { limit: Infinity, label: "$100+" },
]

function number(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return undefined
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function format(value: unknown, unit?: "usd" | "%") {
  const n = number(value)
  return n === undefined ? "—" : unit === "usd" ? usdFmt.format(n) : numberFmt.format(n) + (unit ?? "")
}

function cell(value: unknown, max = 180) {
  if (typeof value !== "string") return "—"
  return value.slice(0, max).replace(/[\r\n\t]+/g, " ").replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!).replace(/[!|[\]*_`\\]/g, "\\$&") || "—"
}

function table(headers: string[], rows: string[][]) {
  if (!rows.length) return ["暂无可核验数据。"]
  return [headers, headers.map(() => "---"), ...rows].map(row => `| ${row.join(" | ")} |`)
}

export function sortedProducts(products: DataRow[]) {
  const unique = new Map<string, DataRow>()
  for (const listing of products) {
    if (typeof listing.asin === "string" && /^[A-Z0-9]{10}$/.test(listing.asin) && !unique.has(listing.asin))
      unique.set(listing.asin, listing)
  }
  return [...unique.values()].sort((a, b) => (number(b.monthly_sales_volume) ?? -1) - (number(a.monthly_sales_volume) ?? -1))
}

function priceBand(product: DataRow) {
  const price = number(product.price)
  return price && bands.find(band => price < band.limit)
}

export function reviewAsins(products: DataRow[]) {
  const sorted = sortedProducts(products)
  const sample: string[] = []
  for (const band of bands) {
    const listing = sorted.find(product => priceBand(product) === band)
    if (listing) sample.push(String(listing.asin))
  }
  return sample
}

function groupedCounts(values: unknown[]) {
  const groups = new Map<string, number>()
  for (const v of values) {
    const key = typeof v === "string" && v ? v : "未提供"
    groups.set(key, (groups.get(key) ?? 0) + 1)
  }
  return [...groups].map(([name, count]) => [cell(name), format(count)])
}

function priceBandRows(products: DataRow[]) {
  return bands.map((band) => {
    const group = products.filter(product => priceBand(product) === band)
    const volumes = group.flatMap(p => number(p.monthly_sales_volume) ?? [])
    const amounts = group.flatMap(p => number(p.monthly_sales_amount) ?? [])
    return [band.label, format(group.length), volumes.length ? format(volumes.reduce((a, b) => a + b, 0)) : "—", format(volumes.length), amounts.length ? format(amounts.reduce((a, b) => a + b, 0), "usd") : "—", format(amounts.length)]
  })
}

function monthRows(trend: unknown[], currentMonth: string) {
  const points = new Map<string, number>()
  for (const entry of trend) {
    if (typeof entry !== "string") continue
    const match = /^(\d{4}-(?:0[1-9]|1[0-2]))=(\d+)$/.exec(entry)
    if (match && match[1] <= currentMonth) points.set(match[1], Number(match[2]))
  }
  const previous = (month: string, offset: number) => {
    const time = new Date(`${month}-01T00:00:00Z`)
    time.setUTCMonth(time.getUTCMonth() - offset)
    return points.get(time.toISOString().slice(0, 7))
  }
  const change = (count: number, baseline?: number) => baseline ? `${numberFmt.format((count / baseline - 1) * 100)}%` : "—"
  return [...points].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => [
    month,
    format(count),
    month === currentMonth ? "—" : change(count, previous(month, 1)),
    month === currentMonth ? "—" : change(count, previous(month, 12)),
    month === currentMonth ? "当月，可能未完结" : "",
  ])
}

export function reviewExcerpts(samples: ReviewSample[]) {
  return samples.flatMap(({ asin, reviews }) => {
    const positive = reviews.filter(review => (number(review.star_rating) ?? 0) >= 4)
    const negative = reviews.filter((review) => {
      const rating = number(review.star_rating)
      return rating !== undefined && rating >= 1 && rating <= 2
    })
    return [...positive.slice(0, 3), ...negative.slice(0, 3)].map(review => ({
      asin,
      date: typeof review.review_date === "string" && /^\d{8}$/.test(review.review_date) ? review.review_date : "",
      rating: number(review.star_rating),
      excerpt: typeof review.content === "string" ? review.content.slice(0, 280) : "",
    })).filter(review => review.excerpt.trim())
  }).map((review, index) => ({ id: `R${index + 1}`, ...review }))
}

export const analysisHeadings = ["购买关注因素与使用场景", "产品结构与关键配置", "关键词布局与否定词假设", "评论主题与未满足需求", "风险、机会与进入判断", "开发配置、定价与验证优先级"] as const

export function renderMarketReport(evidence: MarketEvidence, analysis: Record<string, string> = {}) {
  const { category, snapshotDay, generatedDay, stats, trend, keywords, sources } = evidence
  const products = sortedProducts(evidence.products)
  const salesLeaders = products.filter(row => number(row.monthly_sales_volume) !== undefined).slice(0, 5)
  const brands = Array.isArray(stats.brands_list)
    ? stats.brands_list.filter(Array.isArray).sort((a, b) => (number(b[6]) ?? -1) - (number(a[6]) ?? -1)).slice(0, 5)
    : []
  const sellers = Array.isArray(stats.sellers_list)
    ? stats.sellers_list.filter(Array.isArray).sort((a, b) => (number(b[6]) ?? -1) - (number(a[6]) ?? -1)).slice(0, 5)
    : []
  const price = Array.isArray(stats.category_products_price) ? stats.category_products_price[0] : undefined
  const cutoff = new Date(`${generatedDay}T00:00:00Z`)
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 6, 1)
  const cutoffMonth = cutoff.toISOString().slice(0, 7)
  const cutoffDay = Math.min(Number(generatedDay.slice(8)), new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate())
  const start = `${cutoffMonth}-${String(cutoffDay).padStart(2, "0")}`
  const dated = products.filter(p => typeof p.online_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.online_date) && p.online_date <= generatedDay)
  const recent = dated.filter(p => String(p.online_date) >= start)
  const snippets = reviewExcerpts(evidence.reviews)
  const productLink = (asin: unknown) => `[${String(asin)}](https://www.amazon.com/dp/${String(asin)})`
  const section = (index: number) => analysis[analysisHeadings[index]] ? cell(analysis[analysisHeadings[index]], 2200) : "暂无可核验的综合分析。"
  return [
    `# Amazon 美国站 ${cell(category.path.split(" → ").at(-1))} 市场调研报告`,
    "",
    `- 类目路径：${cell(category.path, 450)}`,
    `- Amazon Node ID：${category.node}`,
    `- 榜单快照：${snapshotDay}。深度数据为生成时查询，报告日期 ${generatedDay}。`,
    "- 口径：Sorftime Top 100 样本估算。商品、关键词和评论各有抽样范围。— 表示缺失或无法计算。",
    "",
    "## 核心结论速览",
    ...table(["指标", "Sorftime 估算"], [
      ["月销量", format(stats.top100_monthly_sales_volume)],
      ["月销售额", format(stats.top100_monthly_sales_amount, "usd")],
      ["样本商品平均售价", format(price, "usd")],
      ["前三品牌销量占比", format(stats.top3_brand_sales_volume_share, "%")],
      ["前三商品销量占比", format(stats.top3_product_sales_volume_share, "%")],
      ["前三卖家销量占比", format(stats.top3_seller_sales_volume_share, "%")],
      ["亚马逊自营销量占比", format(stats.amazon_owned_sales_volume_share, "%")],
      ["平均退货率", format(stats.return_rate, "%")],
    ]),
    "",
    "## 1. 品类市场概况",
    "### 月度销量与季节性",
    ...table(["月份", "估算销量", "环比", "同比", "说明"], monthRows(trend, generatedDay.slice(0, 7))),
    "",
    "### 价格带",
    "按有有效售价的 ASIN 分组。月销量和销额仅加总各列有值的样本。",
    "",
    ...table(["售价", "商品数", "估算月销量", "销量覆盖", "估算月销额", "销额覆盖"], priceBandRows(products)),
    "",
    "### 头部品牌与卖家",
    ...table(["品牌", "商品数", "估算月销量", "样本销量占比"], brands.map(b => [cell(b[0]), format(b[1]), format(b[6]), format(b[7], "%")])),
    "",
    ...table(["卖家", "商品数", "估算月销量", "样本销量占比"], sellers.map(b => [cell(b[0]), format(b[1]), format(b[6]), format(b[7], "%")])),
    "",
    "### 头部商品",
    ...table(["ASIN", "商品", "品牌", "售价", "估算月销量", "评价数"], salesLeaders.map(p => [productLink(p.asin), cell(p.title), cell(p.brand), format(p.price, "usd"), format(p.monthly_sales_volume), format(p.rating_count)])),
    "",
    "### 配送与新品",
    ...table(["服务商配送字段", "商品数"], groupedCounts(products.map(p => p.delivery_type))),
    "",
    `六个月内上架的商品 ${recent.length} 件，有有效上架日期的样本 ${dated.length}/${products.length}。卖家国籍暂无数据。`,
    "",
    ...table(["新品 ASIN", "上架日期", "售价", "估算月销量"], recent.slice(0, 5).map(p => [productLink(p.asin), cell(p.online_date), format(p.price, "usd"), format(p.monthly_sales_volume)])),
    "",
    "## 2. 用户购买关注因素",
    section(0),
    "",
    "## 3. 产品结构分析",
    section(1),
    "",
    "## 4. 关键词分析",
    "以下为已获取关键词中的月搜索量排序。月搜索量、CPC 为 Sorftime 数据，CPC 对应精准匹配出价。",
    "",
    ...table(["关键词", "月搜索量", "CPC", "搜索旺月", "类型"], [...keywords].sort((a, b) => (number(b.monthly_search_volume) ?? -1) - (number(a.monthly_search_volume) ?? -1)).slice(0, 20).map(k => [cell(k.keyword), format(k.monthly_search_volume), format(k.cpc_exact_bid, "usd"), cell(k.search_volume_peak_season), cell(k.keyword_category)])),
    "",
    section(2),
    "",
    "## 5. Review 分析",
    "每个有产品的价格带抽取一个 ASIN，按返回顺序分别摘录最多三条 4–5 星评论和三条 1–2 星评论。摘录用于识别问题线索。",
    "",
    ...table(["证据", "商品", "日期", "星级", "评论节选"], snippets.map(r => [r.id, productLink(r.asin), cell(r.date), format(r.rating), cell(r.excerpt, 280)])),
    "",
    section(3),
    "",
    "## 6. 合规与进入门槛",
    "类目接口未提供已核验的法规适用结论。按拟开发 SKU 的材料、用途、适用人群和销售声明复核监管要求、Amazon 上架政策和知识产权，再确定测试及标签方案。",
    "",
    "## 7–8. 风险、机会与进入判断",
    section(4),
    "",
    "## 9–10. 产品开发、定价与优先级",
    section(5),
    "利润与采购上限需要补齐实际采购、头程、平台费、广告和退货成本。",
    "",
    "## 数据来源",
    "- [Sorftime 市场、关键词与评论数据](https://www.sorftime.com/en-US/mcp)",
    ...sources.map(source => `- [${cell(source.label)}](${source.url})`),
    "",
  ].join("\n")
}
