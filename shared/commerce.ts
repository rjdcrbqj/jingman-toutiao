export const commercePlatforms = [
  { id: "amazon", name: "亚马逊", english: "Amazon", mark: "a", color: "#ff9900", description: "按国家查看商品、销量榜和新品，寻找选品方向。" },
  { id: "shopee", name: "虾皮", english: "Shopee", mark: "S", color: "#ee4d2d", description: "浏览东南亚及拉美站点，对比当地商品与价格。" },
  { id: "tiktok", name: "TikTok Shop", english: "TikTok Shop", mark: "♪", color: "#27c4c4", description: "各国商家入口与官方创意中心，了解内容电商趋势。" },
  { id: "ebay", name: "eBay", english: "eBay", mark: "e", color: "#668cff", description: "按国家浏览商品、交易与卖家工具。" },
  { id: "temu", name: "Temu", english: "Temu", mark: "T", color: "#fb7025", description: "进入全球购物网站，在站内选择配送国家与地区。" },
  { id: "walmart", name: "沃尔玛", english: "Walmart", mark: "✳", color: "#439fff", description: "查看北美购物网站与美国站畅销商品。" },
  { id: "aliexpress", name: "速卖通", english: "AliExpress", mark: "A", color: "#ff5656", description: "进入全球购物网站，在站内切换配送国家与语言。" },
] as const

export type CommercePlatform = typeof commercePlatforms[number]["id"]
export type CommerceKind = "market" | "seller" | "tool"
export interface CommerceLink {
  id: string
  platform: CommercePlatform
  kind: CommerceKind
  label: string
  url: string
  country?: string
  keywords: string
  note?: string
}

const countries: Record<string, [string, string]> = {
  us: ["美国", "United States USA"],
  gb: ["英国", "United Kingdom UK Britain"],
  de: ["德国", "Germany"],
  fr: ["法国", "France"],
  it: ["意大利", "Italy"],
  es: ["西班牙", "Spain"],
  jp: ["日本", "Japan"],
  ca: ["加拿大", "Canada"],
  mx: ["墨西哥", "Mexico"],
  au: ["澳大利亚", "Australia 澳洲"],
  sg: ["新加坡", "Singapore"],
  nl: ["荷兰", "Netherlands"],
  se: ["瑞典", "Sweden"],
  pl: ["波兰", "Poland"],
  be: ["比利时", "Belgium"],
  ie: ["爱尔兰", "Ireland"],
  ae: ["阿联酋", "United Arab Emirates UAE"],
  sa: ["沙特", "Saudi Arabia 沙特阿拉伯"],
  tr: ["土耳其", "Turkey Türkiye"],
  br: ["巴西", "Brazil"],
  in: ["印度", "India"],
  eg: ["埃及", "Egypt"],
  za: ["南非", "South Africa"],
  my: ["马来西亚", "Malaysia"],
  th: ["泰国", "Thailand"],
  id: ["印度尼西亚", "Indonesia 印尼"],
  ph: ["菲律宾", "Philippines"],
  vn: ["越南", "Vietnam"],
  tw: ["中国台湾", "Taiwan 台湾"],
}

function countryLinks(platform: CommercePlatform, kind: CommerceKind, entries: [string, string][]): CommerceLink[] {
  return entries.map(([country, url]) => ({
    id: `${platform}-${kind}-${country}`,
    platform,
    kind,
    country,
    url,
    label: `${countries[country][0]}${kind === "market" ? "站" : "卖家入口"}`,
    keywords: `${country} ${countries[country].join(" ")}`,
  }))
}

const amazonMarkets: [string, string][] = [
  ["us", "https://www.amazon.com/"],
  ["gb", "https://www.amazon.co.uk/"],
  ["de", "https://www.amazon.de/"],
  ["fr", "https://www.amazon.fr/"],
  ["it", "https://www.amazon.it/"],
  ["es", "https://www.amazon.es/"],
  ["jp", "https://www.amazon.co.jp/"],
  ["ca", "https://www.amazon.ca/"],
  ["mx", "https://www.amazon.com.mx/"],
  ["au", "https://www.amazon.com.au/"],
  ["sg", "https://www.amazon.sg/"],
  ["nl", "https://www.amazon.nl/"],
  ["se", "https://www.amazon.se/"],
  ["pl", "https://www.amazon.pl/"],
  ["be", "https://www.amazon.com.be/"],
  ["ie", "https://www.amazon.ie/"],
  ["ae", "https://www.amazon.ae/"],
  ["sa", "https://www.amazon.sa/"],
  ["tr", "https://www.amazon.com.tr/"],
  ["br", "https://www.amazon.com.br/"],
  ["in", "https://www.amazon.in/"],
  ["eg", "https://www.amazon.eg/"],
  ["za", "https://www.amazon.co.za/"],
]

export const commerceLinks: CommerceLink[] = [
  ...countryLinks("amazon", "market", amazonMarkets),
  ...countryLinks("amazon", "seller", amazonMarkets.map(([code, url]) => [code, url.replace("www.", "sellercentral.")])),
  ...countryLinks("shopee", "market", [
    ["sg", "https://shopee.sg/"],
    ["my", "https://shopee.com.my/"],
    ["th", "https://shopee.co.th/"],
    ["id", "https://shopee.co.id/"],
    ["ph", "https://shopee.ph/"],
    ["vn", "https://shopee.vn/"],
    ["tw", "https://shopee.tw/"],
    ["br", "https://shopee.com.br/"],
    ["mx", "https://shopee.com.mx/"],
  ]),
  ...countryLinks("tiktok", "seller", [
    ["us", "https://seller.tiktok.com/"],
    ["gb", "https://seller.tiktok.com/uk"],
    ["sg", "https://seller.tiktok.com/sg"],
    ["my", "https://seller.tiktok.com/my"],
    ["th", "https://seller.tiktok.com/th"],
    ["vn", "https://seller.tiktok.com/vn"],
    ["ph", "https://seller.tiktok.com/ph"],
    ["id", "https://shop-id.tokopedia.com/id/seller"],
    ["jp", "https://seller.tiktok.com/jp"],
    ["mx", "https://seller.tiktok.com/mx"],
    ["br", "https://seller.tiktok.com/br"],
    ["de", "https://seller.tiktok.com/de"],
    ["fr", "https://seller.tiktok.com/fr"],
    ["it", "https://seller.tiktok.com/it"],
    ["es", "https://seller.tiktok.com/es"],
    ["ie", "https://seller.tiktok.com/ie"],
    ["pl", "https://seller.tiktok.com/pl"],
    ["nl", "https://seller.tiktok.com/nl"],
    ["be", "https://seller.tiktok.com/be"],
  ]),
  ...countryLinks("ebay", "market", [
    ["us", "https://www.ebay.com/"],
    ["gb", "https://www.ebay.co.uk/"],
    ["de", "https://www.ebay.de/"],
    ["fr", "https://www.ebay.fr/"],
    ["it", "https://www.ebay.it/"],
    ["es", "https://www.ebay.es/"],
    ["ca", "https://www.ebay.ca/"],
    ["au", "https://www.ebay.com.au/"],
    ["nl", "https://www.ebay.nl/"],
  ]),
  ...countryLinks("walmart", "market", [
    ["us", "https://www.walmart.com/"],
    ["ca", "https://www.walmart.ca/"],
    ["mx", "https://www.walmart.com.mx/"],
  ]),
  { id: "shopee-seller", platform: "shopee", kind: "seller", label: "跨境卖家中心", url: "https://seller.shopee.cn/", keywords: "跨境 中国 China 全球 Global", note: "登录后选择已开通站点" },
  { id: "tiktok-market", platform: "tiktok", kind: "market", label: "TikTok Shop 购物入口", url: "https://www.tiktok.com/shop", keywords: "全球 Global 购物", note: "商品展示取决于地区及账号" },
  { id: "tiktok-global", platform: "tiktok", kind: "seller", label: "跨境卖家中心", url: "https://seller.tiktokshopglobalselling.com/", keywords: "跨境 中国 China 全球 Global", note: "各国入口为官方商家门户" },
  { id: "ebay-seller", platform: "ebay", kind: "seller", label: "Seller Hub 卖家中心", url: "https://www.ebay.com/sh/ovw", keywords: "全球 Global 卖家", note: "登录后管理店铺" },
  { id: "temu-market", platform: "temu", kind: "market", label: "Temu 全球站", url: "https://www.temu.com/", keywords: "全球 Global 多国 购物", note: "在站内切换配送国家与地区" },
  { id: "temu-seller", platform: "temu", kind: "seller", label: "Temu 卖家中心", url: "https://seller.kuajingmaihuo.com/", keywords: "跨境 中国 China 全球 Global", note: "跨境商家登录入口" },
  { id: "walmart-seller", platform: "walmart", kind: "seller", label: "美国卖家中心", url: "https://seller.walmart.com/", country: "us", keywords: "us 美国 United States USA", note: "Seller Center" },
  { id: "aliexpress-market", platform: "aliexpress", kind: "market", label: "速卖通全球站", url: "https://www.aliexpress.com/", keywords: "全球 Global 多国 购物", note: "在站内选择配送国家及语言" },
  { id: "aliexpress-seller", platform: "aliexpress", kind: "seller", label: "速卖通卖家中心", url: "https://gsp.aliexpress.com/", keywords: "跨境 中国 China 全球 Global", note: "全球卖家平台" },
  { id: "amazon-bestsellers", platform: "amazon", kind: "tool", label: "美国销售榜", url: "https://www.amazon.com/gp/bestsellers", country: "us", keywords: "us 美国 USA 销量 排行榜 Best Sellers" },
  { id: "amazon-new", platform: "amazon", kind: "tool", label: "美国新品榜", url: "https://www.amazon.com/gp/new-releases", country: "us", keywords: "us 美国 USA 新品 New Releases" },
  { id: "amazon-movers", platform: "amazon", kind: "tool", label: "美国飙升榜", url: "https://www.amazon.com/gp/movers-and-shakers", country: "us", keywords: "us 美国 USA 趋势 Movers Shakers" },
  { id: "amazon-opportunity", platform: "amazon", kind: "tool", label: "商机探测器", url: "https://sellercentral.amazon.com/opportunity-explorer", keywords: "商机 选品 Opportunity Explorer", note: "需卖家账号及相应权限" },
  { id: "tiktok-creative", platform: "tiktok", kind: "tool", label: "TikTok 创意中心", url: "https://ads.tiktok.com/business/creativecenter/pc/en", keywords: "趋势 创意 Creative Center 热门", note: "在工具内选择目标国家" },
  { id: "shopee-learn", platform: "shopee", kind: "tool", label: "虾皮卖家学习中心", url: "https://shopee.cn/edu", keywords: "学习 选品 教程 Education" },
  { id: "ebay-research", platform: "ebay", kind: "tool", label: "Product Research 商品研究", url: "https://www.ebay.com/sh/research", keywords: "商品 研究 选品 Terapeak Research", note: "需登录卖家账号" },
  { id: "temu-bestsellers", platform: "temu", kind: "tool", label: "Temu 畅销榜", url: "https://www.temu.com/channel/best-sellers.html", keywords: "畅销 热销 Best Sellers", note: "榜单随站内配送地区变化" },
  { id: "walmart-bestsellers", platform: "walmart", kind: "tool", label: "美国畅销商品", url: "https://www.walmart.com/shop/best-sellers", country: "us", keywords: "us 美国 USA 畅销 Best Sellers" },
]

export function filterCommerceLinks(platform: CommercePlatform | "all", query: string, kind?: CommerceKind): CommerceLink[] {
  const tokens = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)
  return commerceLinks.filter((link) => {
    if ((platform !== "all" && link.platform !== platform) || (kind && link.kind !== kind)) return false
    const source = commercePlatforms.find(item => item.id === link.platform)!
    const text = `${source.id} ${source.name} ${source.english} ${link.label} ${link.keywords}`.toLowerCase()
    return tokens.every(token => /^[a-z]{1,3}$/.test(token) ? text.split(/[^a-z]+/).includes(token) : text.includes(token))
  })
}
