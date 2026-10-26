import { describe, expect, it } from "vitest"
import { filterCommerceLinks } from "../shared/commerce"
import { filterResearchLinks } from "../shared/product-research"

import { filterSupplySites } from "../shared/supply-sites"

import { logisticsDirectoryEntries } from "../shared/transport-logistics"
import { filterStoreGuides, storeGuides } from "../shared/store-guides"
import { transportCoverage } from "../shared/transport-coverage"
import { defaultTransportFilters, filterTransportSites, parseTransportFilters, transportSites } from "../shared/transport-sites"

describe("开店指南", () => {
  it("完整收录知识大纲18项，链接指向原指南而不是入驻注册或推广页", () => {
    expect(storeGuides).toHaveLength(18)
    expect(new Set(storeGuides.map(guide => guide.id)).size).toBe(18)
    expect(storeGuides.every(guide => new URL(guide.url).hostname === "www.amz123.com" && !new URL(guide.url).search)).toBe(true)
    expect(filterStoreGuides("虾皮").map(guide => guide.url)).toEqual(["https://www.amz123.com/guide/shopee"])
    expect(filterStoreGuides("万里汇").map(guide => guide.url)).toEqual(["https://www.amz123.com/guide/worldfirst"])
  })
  it("支持服务分类、组合关键词与大小写搜索，找不到时不混入其他内容", () => {
    expect(filterStoreGuides("收款")).toHaveLength(4)
    expect(filterStoreGuides("shein 欧盟").map(guide => guide.id)).toEqual(["sheinbantuoguaneu"])
    expect(filterStoreGuides("物流 清关").map(guide => guide.id)).toEqual(["wuliudagang"])
    expect(filterStoreGuides("不存在的指南")).toEqual([])
  })
})

describe("跨境运输导航", () => {
  it("覆盖找物流完整93条来源，合并同企业重复入口且保留名称搜索", () => {
    expect(logisticsDirectoryEntries).toHaveLength(93)
    expect(new Set(logisticsDirectoryEntries.map(entry => entry.sourceId)).size).toBe(93)
    for (const entry of logisticsDirectoryEntries) {
      expect(transportSites.some(site => site.id === entry.siteId), entry.sourceId).toBe(true)
      expect(filterTransportSites(entry.name).some(site => site.id === entry.siteId), entry.name).toBe(true)
      expect(transportCoverage[entry.siteId].logo).toMatch(/^\/transport-logos\/[\w-]+\.webp$/)
    }
    expect(filterTransportSites("凯琦")).toHaveLength(1)
    expect(filterTransportSites("联合运通")).toHaveLength(1)
    expect(filterTransportSites("众包")[0].id).toBe(filterTransportSites("众派")[0].id)
    expect(filterTransportSites("云途物流")[0].id).not.toBe(filterTransportSites("云途货运")[0].id)
    expect(filterTransportSites("大森林", { ...defaultTransportFilters, countries: ["日本"] })).toHaveLength(1)
    expect(filterTransportSites("大森林 FBA")).toHaveLength(1)
  })
  it("运输与仓库分开筛选，多选可匹配任意或全部目的地，并与搜索叠加", () => {
    const filters = { ...defaultTransportFilters, countries: ["美国", "加拿大"] }
    expect(filterTransportSites("邑通达", filters)).toHaveLength(1)
    expect(filterTransportSites("邑通达", { ...filters, match: "all" })).toHaveLength(1)
    expect(filterTransportSites("天诚", { ...filters, match: "all" })).toHaveLength(0)
    expect(filterTransportSites("天诚", filters)).toHaveLength(1)
    expect(filterTransportSites("Concord", { ...filters, countries: ["美国"] })).toHaveLength(0)
    expect(filterTransportSites("Concord", { ...filters, scope: "warehouses", countries: ["美国"] })).toHaveLength(1)
    expect(filterTransportSites("Concord", { ...filters, countries: ["待确认"] })).toHaveLength(1)
    expect(filterTransportSites("Octopia", { ...filters, scope: "warehouses", countries: ["法国"] })).toHaveLength(0)
  })
  it("本机筛选设置损坏时恢复默认，忽略未知国家并去重", () => {
    expect(parseTransportFilters("invalid")).toEqual(defaultTransportFilters)
    expect(parseTransportFilters("{\"scope\":\"warehouses\",\"match\":\"all\",\"countries\":[\"美国\",\"美国\",\"虚构国家\"]}")).toEqual({ scope: "warehouses", match: "all", countries: ["美国"] })
    expect(parseTransportFilters("{\"scope\":\"invalid\",\"countries\":[\"美国\"]}")).toEqual(defaultTransportFilters)
  })
  it("合并重复推荐项，并按真实企业名称搜索", () => {
    expect(filterTransportSites("")).toHaveLength(120)
    expect(filterTransportSites("优仓")).toHaveLength(1)
    expect(filterTransportSites("枫筝").map(site => site.url)).toEqual(["https://www.mkite.cn/"])
  })
  it("缺少明确官网时展示资料页，不编造官网地址", () => {
    expect(filterTransportSites("Concord").map(site => [site.url, site.kind])).toEqual([["https://www.amz123.com/concord", "profile"]])
    expect(filterTransportSites("不存在的企业")).toEqual([])
  })
})

describe("货源网站搜索", () => {
  it("按供应商名称找到直接入口，排除推广跳转链接", () => {
    expect(filterSupplySites(" 赛盈 ").map(site => site.url)).toEqual(["https://www.saleyee.com/"])
    expect(filterSupplySites("1688").map(site => site.url)).toEqual(["https://www.1688.com/"])
  })

  it("支持大小写与组合关键词，无匹配时返回空列表", () => {
    expect(filterSupplySites("pod 灵图").map(site => site.url)).toEqual(["https://www.ipoddy.cn/"])
    expect(filterSupplySites("不存在的供应商")).toEqual([])
  })
})

describe("选品分析工具导航", () => {
  it("按国家查找榜单，并保留各自的官方目标地址", () => {
    expect(filterResearchLinks("all", "日本").map(link => link.url)).toEqual(["https://www.amazon.co.jp/gp/bestsellers"])
    expect(filterResearchLinks("all", "谷歌 趋势").map(link => link.url)).toEqual(["https://trends.google.com/"])
  })

  it("分类与搜索同时生效，无匹配不会显示无关的工具", () => {
    expect(filterResearchLinks("crowdfunding", " KICKSTARTER ").map(link => link.url)).toEqual(["https://www.kickstarter.com/"])
    expect(filterResearchLinks("rankings", "Kickstarter")).toEqual([])
    expect(filterResearchLinks("all", "不存在的工具")).toEqual([])
  })
})

describe("跨境电商导航筛选", () => {
  it("提供可用的国家与入口筛选，而非把卖家入口当作购物网站", () => {
    const find = filterCommerceLinks
    expect(find("amazon", " 日本 ", "market").map(link => link.url)).toEqual(["https://www.amazon.co.jp/"])
    expect(find("shopee", "越南", "market").map(link => link.url)).toEqual(["https://shopee.vn/"])
    expect(find("tiktok", "美国", "seller").map(link => link.url)).toEqual(["https://seller.tiktok.com/"])
    expect(find("tiktok", "美国", "market")).toEqual([])
  })

  it("支持中英文平台和国家搜索，且尊重当前平台范围", () => {
    const find = filterCommerceLinks
    expect(find("all", "TikTok Japan", "seller").map(link => link.url)).toEqual(["https://seller.tiktok.com/jp"])
    expect(find("amazon", "US", "market").map(link => link.url)).toEqual(["https://www.amazon.com/"])
    expect(find("all", "虾皮 马来西亚", "market").map(link => link.url)).toEqual(["https://shopee.com.my/"])
    expect(find("amazon", "shopee")).toEqual([])
    expect(find("all", "不存在的国家")).toEqual([])
  })
})
