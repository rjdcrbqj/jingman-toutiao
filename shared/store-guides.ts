export interface StoreGuide {
  id: string
  label: string
  category: string
  description: string
  keywords: string
  url: string
  icon: string
}

// AMZ123 知识大纲18项，核对于2026-10-26；链接至原指南，不转向注册或推广页面。
export const storeGuides: StoreGuide[] = [
  {
    id: "quanqiukaidian",
    label: "新手开店指南",
    category: "入门基础",
    description: "了解开店流程、准备材料与运营步骤。",
    keywords: "新手 开店 入驻 准备 全球 平台",
    url: "https://www.amz123.com/guide/quanqiukaidian",
    icon: "/guide-icons/quanqiukaidian.webp",
  },
  {
    id: "wuliudagang",
    label: "物流知识大纲",
    category: "入门基础",
    description: "认识运输术语、清关流程与物流工具。",
    keywords: "物流 清关 运输 货代 海外仓",
    url: "https://www.amz123.com/wuliudagang",
    icon: "/guide-icons/wuliudagang.jpg",
  },
  {
    id: "kuajingdianshang",
    label: "跨境电商新手指南",
    category: "入门基础",
    description: "从平台选择开始了解跨境业务。",
    keywords: "跨境 电商 新手 选品 营销 入门",
    url: "https://www.amz123.com/guide/kuajingdianshang",
    icon: "/guide-icons/kuajingdianshang.jpg",
  },
  {
    id: "shopee",
    label: "Shopee",
    category: "平台开店",
    description: "查看虾皮卖家的入驻操作教程。",
    keywords: "虾皮 shopee 入驻",
    url: "https://www.amz123.com/guide/shopee",
    icon: "/guide-icons/shopee.png",
  },
  {
    id: "temubantuoguan",
    label: "Temu半托管",
    category: "平台开店",
    description: "了解半托管的入驻与运营安排。",
    keywords: "Temu 拼多多 半托管",
    url: "https://www.amz123.com/guide/temubantuoguan",
    icon: "/guide-icons/temubantuoguan.png",
  },
  {
    id: "ozon",
    label: "Ozon",
    category: "平台开店",
    description: "查阅入驻常见问题及平台规则。",
    keywords: "Ozon 俄罗斯 俄区",
    url: "https://www.amz123.com/guide/ozon",
    icon: "/guide-icons/ozon.png",
  },
  {
    id: "walmart",
    label: "Walmart",
    category: "平台开店",
    description: "了解沃尔玛注册步骤与平台要求。",
    keywords: "沃尔玛 Walmart 美国",
    url: "https://www.amz123.com/guide/walmart",
    icon: "/guide-icons/walmart.png",
  },
  {
    id: "aliexpress",
    label: "AliExpress",
    category: "平台开店",
    description: "查阅速卖通开店要求与运营问答。",
    keywords: "速卖通 AliExpress 阿里",
    url: "https://www.amz123.com/guide/aliexpress",
    icon: "/guide-icons/aliexpress.png",
  },
  {
    id: "emag",
    label: "eMAG",
    category: "平台开店",
    description: "了解注册、后台操作与店铺推广。",
    keywords: "eMAG 罗马尼亚 东欧",
    url: "https://www.amz123.com/guide/emag",
    icon: "/guide-icons/emag.png",
  },
  {
    id: "coupang",
    label: "Coupang",
    category: "平台开店",
    description: "了解酷澎开店与商品选择。",
    keywords: "酷澎 Coupang 韩国",
    url: "https://www.amz123.com/guide/coupang",
    icon: "/guide-icons/coupang.png",
  },
  {
    id: "fruugo",
    label: "Fruugo",
    category: "平台开店",
    description: "查阅商家申请步骤和经营要求。",
    keywords: "Fruugo 英国 欧洲",
    url: "https://www.amz123.com/guide/fruugo",
    icon: "/guide-icons/fruugo.png",
  },
  {
    id: "wildberries",
    label: "Wildberries",
    category: "平台开店",
    description: "了解野莓注册和店铺运营规则。",
    keywords: "Wildberries 野莓 WB 俄罗斯",
    url: "https://www.amz123.com/guide/wildberries",
    icon: "/guide-icons/wildberries.jpg",
  },
  {
    id: "airwallex",
    label: "Airwallex",
    category: "收款账户",
    description: "查看空中云汇账户使用与收款教程。",
    keywords: "Airwallex 空中云汇 收款 支付",
    url: "https://www.amz123.com/guide/airwallex",
    icon: "/guide-icons/airwallex.png",
  },
  {
    id: "worldfirst",
    label: "WorldFirst",
    category: "收款账户",
    description: "了解万里汇认证和账户绑定。",
    keywords: "WorldFirst Worldfirst 万里汇 收款 支付",
    url: "https://www.amz123.com/guide/worldfirst",
    icon: "/guide-icons/worldfirst.png",
  },
  {
    id: "lianlian",
    label: "连连LianLian",
    category: "收款账户",
    description: "查看连连账户使用与收款问答。",
    keywords: "LianLian 连连 收款 支付",
    url: "https://www.amz123.com/guide/lianlian",
    icon: "/guide-icons/lianlian.webp",
  },
  {
    id: "pingpong",
    label: "PingPong",
    category: "收款账户",
    description: "了解账户注册与平台收款问题。",
    keywords: "PingPong 乒乓 收款 支付",
    url: "https://www.amz123.com/guide/pingpong",
    icon: "/guide-icons/pingpong.png",
  },
  {
    id: "sheinbantuoguaneu",
    label: "SHEIN半托管",
    category: "平台开店",
    description: "查阅欧盟地区半托管运营教程。",
    keywords: "SHEIN 希音 欧盟 EU 欧洲 半托管",
    url: "https://www.amz123.com/guide/sheinbantuoguaneu",
    icon: "/guide-icons/sheinbantuoguaneu.png",
  },
  {
    id: "lazadazhinan",
    label: "Lazada",
    category: "平台开店",
    description: "了解东南亚市场开店与店铺运营。",
    keywords: "Lazada 来赞达 东南亚",
    url: "https://www.amz123.com/guide/lazadazhinan",
    icon: "/guide-icons/lazadazhinan.webp",
  },
]

export function filterStoreGuides(query: string): StoreGuide[] {
  const tokens = query.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)
  return storeGuides.filter(guide => tokens.every(token => `${guide.label} ${guide.category} ${guide.description} ${guide.keywords}`.toLowerCase().includes(token)))
}
