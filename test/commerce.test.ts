import { describe, expect, it } from "vitest"
import { filterCommerceLinks } from "../shared/commerce"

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
