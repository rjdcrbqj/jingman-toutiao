import { transportCoverage } from "./transport-coverage"
import { additionalTransportSites, logisticsDirectoryEntries } from "./transport-logistics"

export interface TransportSite {
  id: string
  label: string
  description: string
  url: string
  kind: "official" | "profile"
  keywords: string
}

const originalTransportSites: TransportSite[] = [
  {
    id: "btdhwc",
    label: "宝通达海外仓",
    description: "平台电商一件代发与海外仓",
    url: "https://www.btdair.com/",
    kind: "official",
    keywords: "btdhwc 宝通达海外仓 平台电商一件代发与海外仓",
  },
  {
    id: "mkite",
    label: "枫筝加拿大海外仓",
    description: "加拿大海外仓与售后服务",
    url: "https://www.mkite.cn/",
    kind: "official",
    keywords: "mkite 枫筝加拿大海外仓 加拿大海外仓与售后服务",
  },
  {
    id: "ytd",
    label: "邑通达海外仓",
    description: "一件代发、退货换标与中转",
    url: "http://www.ytdhwc.com/",
    kind: "official",
    keywords: "ytd 邑通达海外仓 一件代发、退货换标与中转",
  },
  {
    id: "ywdps",
    label: "义乌达派思",
    description: "海外仓、头程物流与电商退货",
    url: "https://www.worlddps.com/",
    kind: "official",
    keywords: "ywdps 义乌达派思 海外仓、头程物流与电商退货",
  },
  {
    id: "gandaofull",
    label: "GanDaoFull甘道夫海外仓",
    description: "海外仓储与配送服务",
    url: "https://www.gandaofull.com/",
    kind: "official",
    keywords: "gandaofull GanDaoFull甘道夫海外仓 海外仓储与配送服务",
  },
  {
    id: "uccang",
    label: "优仓海外仓",
    description: "退货换标、代发与中转",
    url: "http://www.uccang.cn/",
    kind: "official",
    keywords: "uccang 优仓海外仓 退货换标、代发与中转",
  },
  {
    id: "zpai",
    label: "众派海外仓",
    description: "中大件与超大件物流仓储",
    url: "https://www.zbao56.com/",
    kind: "official",
    keywords: "zpai 众派海外仓 中大件与超大件物流仓储",
  },
  {
    id: "panethostech",
    label: "π仓海外仓",
    description: "美国代发、换标与中转",
    url: "https://www.pnglb.com/",
    kind: "official",
    keywords: "panethostech π仓海外仓 美国代发、换标与中转",
  },
  {
    id: "xjexpress",
    label: "小鲸海外仓",
    description: "美国海外仓与专线小包",
    url: "http://www.xjwms.cn/",
    kind: "official",
    keywords: "xjexpress 小鲸海外仓 美国海外仓与专线小包",
  },
  {
    id: "amassecom",
    label: "美设跨境海外仓",
    description: "多场景海外物流与仓储",
    url: "https://www.amassec.com/cn/",
    kind: "official",
    keywords: "amassecom 美设跨境海外仓 多场景海外物流与仓储",
  },
  {
    id: "ticehato",
    label: "天诚浩通海外仓",
    description: "美国小件一件代发",
    url: "https://www.ticehato.com/",
    kind: "official",
    keywords: "ticehato 天诚浩通海外仓 美国小件一件代发",
  },
  {
    id: "shanbiao",
    label: "闪标海外仓",
    description: "换标与质检服务",
    url: "https://www.amz123.com/shanbiao",
    kind: "profile",
    keywords: "shanbiao 闪标海外仓 换标与质检服务",
  },
  {
    id: "linkfreight",
    label: "Link Freight海外仓",
    description: "美国海外仓、一件代发与转运",
    url: "https://linkfreightexpress.com/",
    kind: "official",
    keywords: "linkfreight Link Freight海外仓 美国海外仓、一件代发与转运",
  },
  {
    id: "jichufuwu",
    label: "Logistar壹仓海外仓",
    description: "中大件与超大件派送服务",
    url: "https://www.szyiheguoji.com/jichufuwu",
    kind: "official",
    keywords: "jichufuwu Logistar壹仓海外仓 中大件与超大件派送服务",
  },
  {
    id: "gete",
    label: "格特海外仓",
    description: "北美与欧洲仓储、中转与换标",
    url: "https://www.amz123.com/gete",
    kind: "profile",
    keywords: "gete 格特海外仓 北美与欧洲仓储、中转与换标",
  },
  {
    id: "octopiahwc",
    label: "Octopia欧洲海外仓",
    description: "欧洲海外仓与一件代发",
    url: "https://octopia.com/fulfillment/",
    kind: "official",
    keywords: "octopiahwc Octopia欧洲海外仓 欧洲海外仓与一件代发",
  },
  {
    id: "yjhwc",
    label: "壹家海外仓",
    description: "移仓换标、一件代发与中转",
    url: "http://www.yjhwc.cn/",
    kind: "official",
    keywords: "yjhwc 壹家海外仓 移仓换标、一件代发与中转",
  },
  {
    id: "jlwl",
    label: "嘉霖供应链",
    description: "头程海运、海外仓与FBA中转",
    url: "https://www.jl-wl.com/",
    kind: "official",
    keywords: "jlwl 嘉霖供应链 头程海运、海外仓与FBA中转",
  },
  {
    id: "wanxiang",
    label: "万象云仓",
    description: "美国与印尼一件代发",
    url: "http://www.wanxiang-vip.com/",
    kind: "official",
    keywords: "wanxiang 万象云仓 美国与印尼一件代发",
  },
  {
    id: "broadi",
    label: "宽联海外仓",
    description: "美国仓储与物流服务",
    url: "http://www.broadi.com/",
    kind: "official",
    keywords: "broadi 宽联海外仓 美国仓储与物流服务",
  },
  {
    id: "anmei",
    label: "安美安仓",
    description: "清关、拖柜、退换货与代发",
    url: "https://www.anmeigroup.com/",
    kind: "official",
    keywords: "anmei 安美安仓 清关、拖柜、退换货与代发",
  },
  {
    id: "xuansihwc",
    label: "炫思南非海外仓",
    description: "南非海外仓与一件代发",
    url: "http://xuansiexpress.com/",
    kind: "official",
    keywords: "xuansihwc 炫思南非海外仓 南非海外仓与一件代发",
  },
  {
    id: "yqn",
    label: "YQN运去哪",
    description: "美国、墨西哥与欧洲头仓配",
    url: "https://www.yqn.com/cn/",
    kind: "official",
    keywords: "yqn YQN运去哪 美国、墨西哥与欧洲头仓配",
  },
  {
    id: "dmyc",
    label: "大迈云仓",
    description: "欧美代发、FBA中转与换标",
    url: "http://dmyc1688.com/",
    kind: "official",
    keywords: "dmyc 大迈云仓 欧美代发、FBA中转与换标",
  },
  {
    id: "xinan",
    label: "心安海外仓",
    description: "英德美海外仓与仓库服务",
    url: "https://www.amz123.com/xinan",
    kind: "profile",
    keywords: "xinan 心安海外仓 英德美海外仓与仓库服务",
  },
  {
    id: "hpk",
    label: "海派艇海外仓",
    description: "美国仓储与中大件交付",
    url: "https://www.hipacking.com/",
    kind: "official",
    keywords: "hpk 海派艇海外仓 美国仓储与中大件交付",
  },
  {
    id: "kingkongchain",
    label: "猩猩国际供应链",
    description: "一件代发、暂存与中转",
    url: "http://www.kingkongchain.com.cn/",
    kind: "official",
    keywords: "kingkongchain 猩猩国际供应链 一件代发、暂存与中转",
  },
  {
    id: "sgr",
    label: "SGR北美海外仓",
    description: "北美仓储、大件派送与定制服务",
    url: "http://www.sgrinternational.com/",
    kind: "official",
    keywords: "sgr SGR北美海外仓 北美仓储、大件派送与定制服务",
  },
  {
    id: "mdhwc",
    label: "马丁海外仓",
    description: "欧美中小件仓储与配套服务",
    url: "http://www.mdhwc.com/",
    kind: "official",
    keywords: "mdhwc 马丁海外仓 欧美中小件仓储与配套服务",
  },
  {
    id: "igetcang",
    label: "法思特海外仓",
    description: "代发、退货换标与全球转运",
    url: "https://www.amz123.com/igetcang",
    kind: "profile",
    keywords: "igetcang 法思特海外仓 代发、退货换标与全球转运",
  },
  {
    id: "unidoor",
    label: "邮立达海外仓",
    description: "头程物流、代发与库存处理",
    url: "https://www.unidoor.net/",
    kind: "official",
    keywords: "unidoor 邮立达海外仓 头程物流、代发与库存处理",
  },
  {
    id: "concord",
    label: "Concord康可海外仓",
    description: "售后检测、维修、翻新与代发",
    url: "https://www.amz123.com/concord",
    kind: "profile",
    keywords: "concord Concord康可海外仓 售后检测、维修、翻新与代发",
  },
  {
    id: "bichain",
    label: "佰仓科技",
    description: "跨境电商仓配解决方案",
    url: "https://www.bi-chain.com/",
    kind: "official",
    keywords: "bichain 佰仓科技 跨境电商仓配解决方案",
  },
  {
    id: "seaya",
    label: "Seayayun雅仓",
    description: "东南亚、墨西哥与巴西海外仓",
    url: "https://seaya.cn/",
    kind: "official",
    keywords: "seaya Seayayun雅仓 东南亚、墨西哥与巴西海外仓",
  },
  {
    id: "sziil",
    label: "中南海外仓",
    description: "美国加拿大FBA与大件供应链",
    url: "http://www.sz-iil.com/",
    kind: "official",
    keywords: "sziil 中南海外仓 美国加拿大FBA与大件供应链",
  },
  {
    id: "jdl",
    label: "京东物流海外仓",
    description: "全球仓储与供应链服务",
    url: "https://www.jingdonglogistics.com/",
    kind: "official",
    keywords: "jdl 京东物流海外仓 全球仓储与供应链服务",
  },
  {
    id: "fest7",
    label: "FEST7海外仓",
    description: "意大利海外仓与仓储服务",
    url: "https://www.fest7.com/",
    kind: "official",
    keywords: "fest7 FEST7海外仓 意大利海外仓与仓储服务",
  },
  {
    id: "dicang",
    label: "嘀嗒嘀海外仓",
    description: "欧美海外仓代发、暂存与中转",
    url: "https://www.mydidadi.com/",
    kind: "official",
    keywords: "dicang 嘀嗒嘀海外仓 欧美海外仓代发、暂存与中转",
  },
]

const combinedNames: Record<string, string> = {
  zpai: "众包物流 / 众派海外仓",
  amassecom: "美设跨境 / 海外仓",
  jdl: "京东物流 / 海外仓",
  btdhwc: "宝通达物流 / 海外仓",
  dicang: "嘀嗒嘀物流科技 / 海外仓",
  xuansihwc: "炫思速运 / 南非海外仓",
  sziil: "中南通达物流 / 海外仓",
  jlwl: "嘉霖物流 / 供应链",
  jichufuwu: "壹合国际 / Logistar壹仓",
}

export const transportSites: TransportSite[] = [...originalTransportSites, ...additionalTransportSites].map(site => ({
  ...site,
  label: combinedNames[site.id] || site.label,
  keywords: `${site.keywords} ${site.label} ${logisticsDirectoryEntries.filter(entry => entry.siteId === site.id).map(entry => `${entry.name} ${entry.sourceId}`).join(" ")}`,
}))

export interface TransportFilters {
  scope: "destinations" | "warehouses"
  match: "any" | "all"
  countries: string[]
}

export const transportFilterKey = "jingman-transport-filters-v1"
export const defaultTransportFilters: TransportFilters = { scope: "destinations", match: "any", countries: [] }
export const transportCountries = [...new Set(Object.values(transportCoverage).flatMap(site => [...site.destinations, ...site.warehouses]))].sort((a, b) => a.localeCompare(b, "zh-CN"))
export const transportCountryOptions = [...transportCountries, "待确认"]

export function parseTransportFilters(raw: string | null): TransportFilters {
  try {
    const value = JSON.parse(raw || "null")
    if (!value || !["destinations", "warehouses"].includes(value.scope) || !["any", "all"].includes(value.match) || !Array.isArray(value.countries)) return { ...defaultTransportFilters, countries: [] }
    return { scope: value.scope, match: value.match, countries: [...new Set<string>(value.countries.filter((country: unknown) => typeof country === "string" && transportCountryOptions.includes(country)))] }
  } catch {
    return { ...defaultTransportFilters, countries: [] }
  }
}

export function filterTransportSites(query: string, filters: TransportFilters = defaultTransportFilters): TransportSite[] {
  const tokens = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)
  return transportSites.filter((site) => {
    const coverage = transportCoverage[site.id]
    const search = `${site.label} ${site.description} ${site.keywords} ${coverage.destinations.join(" ")} ${coverage.warehouses.join(" ")}`.toLowerCase()
    if (!tokens.every(token => search.includes(token))) return false
    const countries = coverage[filters.scope]
    const matches = (country: string) => country === "待确认" ? countries.length === 0 : countries.includes(country)
    return filters.countries.length === 0 || (filters.match === "all" ? filters.countries.every(matches) : filters.countries.some(matches))
  })
}
