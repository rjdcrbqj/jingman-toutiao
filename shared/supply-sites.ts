export interface SupplySite {
  id: string
  label: string
  url: string
  description: string
  badge: string
  color: string
  keywords: string
}

export const supplySites: SupplySite[] = [
  { id: "1688", label: "1688", url: "https://www.1688.com/", description: "国内批发、工厂与商品采购入口", badge: "1688", color: "#ff6a00", keywords: "阿里巴巴 国内 工厂 批发 采购" },
  { id: "easyseller", label: "亿迈分销商城", url: "https://dcmshop.easyseller.com/", description: "跨境商品供货与分销商城", badge: "亿迈", color: "#6d85f5", keywords: "EasySeller 亿迈 分销 货源" },
  { id: "saleyee", label: "赛盈分销", url: "https://www.saleyee.com/", description: "跨境分销与一件代发平台", badge: "SY", color: "#e4433e", keywords: "SaleYee 赛盈 分销 一件代发" },
  { id: "4supply", label: "4supply分销", url: "https://www.4supply.com/", description: "跨境货源与商品分销入口", badge: "4S", color: "#4895db", keywords: "4supply 供货 分销 跨境" },
  { id: "gigacloud", label: "大健云仓", url: "https://www.gigacloudtech.cn/", description: "大件商品供货与海外仓业务入口", badge: "大健", color: "#4265b0", keywords: "GigaCloud 大件 家具 海外仓" },
  { id: "hicustom", label: "全球POD货盘", url: "https://www.hicustom.com/", description: "指纹科技按需定制与POD商品入口", badge: "POD", color: "#615df5", keywords: "HiCustom 全球 POD 指纹科技 定制 按需打印" },
  { id: "eggracks", label: "北美分销", url: "https://www.eggracks.com/", description: "北美商品供货与分销平台入口", badge: "ER", color: "#e8a32c", keywords: "EggRacks 北美 分销 海外货源" },
  { id: "alibaba", label: "阿里国际", url: "https://www.alibaba.com/", description: "国际批发、供应商与商品采购入口", badge: "阿里", color: "#ff6a00", keywords: "Alibaba 阿里巴巴 国际站 全球 B2B 采购" },
  { id: "ipoddy", label: "灵图iPoddy", url: "https://www.ipoddy.cn/", description: "POD按需定制与商品服务入口", badge: "IP", color: "#e86d3b", keywords: "灵图 iPoddy POD 定制 按需打印" },
]

export function filterSupplySites(query: string): SupplySite[] {
  const tokens = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)
  return supplySites.filter(site => tokens.every(token => `${site.label} ${site.description} ${site.keywords}`.toLowerCase().includes(token)))
}
