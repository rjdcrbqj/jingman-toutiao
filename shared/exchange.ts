export const bankSource = "https://www.boc.cn/sourcedb/whpj/"
export const referenceSource = "https://www.exchangerate-api.com"
export const commonCurrencies = ["CNY", "USD", "EUR", "GBP", "JPY", "HKD", "AUD", "CAD", "SGD", "CHF", "KRW", "THB", "MYR", "VND", "IDR", "PHP", "AED", "NZD"]

export const bankLinks = [
  { name: "中国银行", icon: "/banks/zhongguo.png", url: bankSource },
  { name: "工商银行", icon: "/banks/gongshang.png", url: "https://www.icbc.com.cn/column/1438058341489590354.html" },
  { name: "建设银行", icon: "/banks/jianshe.jpeg", url: "https://finance.ccb.cn/cn/forex/exchange-quotations.html?tab=0" },
  { name: "交通银行", icon: "/banks/jiaotong.png", url: "https://www.bankcomm.com/BankCommSite/zonghang/cn/newWhpj/foreignExchangeSearch_Cn.html" },
  { name: "农业银行", icon: "/banks/nongye.jpeg", url: "https://ewealth.abchina.com/foreignexchange/" },
  { name: "招商银行", icon: "/banks/zhaoshang.jpeg", url: "https://fx.cmbchina.cn/hq/" },
  { name: "光大银行", icon: "/banks/guangda.png", url: "https://www.cebbank.com/site/ygzx/whpj/index.html?page=1" },
  { name: "平安银行", icon: "/banks/pinan.png", url: "https://bank.pingan.com/geren/waihuipaijia.shtml" },
  { name: "中信银行", icon: "/banks/zhongxin.jpeg", url: "https://www.citicbank.com/common/financialnews/news/201606/t20160608_56604.html" },
  { name: "华夏银行", icon: "/banks/huaxia.png", url: "https://psbank.hxb.com.cn/gateway/forexquote.jsp" },
  { name: "广发银行", icon: "/banks/guangfa.png", url: "https://www.cgbchina.com.cn/Info/12154717" },
  { name: "民生银行", icon: "/banks/minsheng.jpeg", url: "https://www.cmbc.com.cn/cmbc_new/gjs/swj/zyppswj/index.html" },
  { name: "浦发银行", icon: "/banks/pufa.jpeg", url: "https://www.spdb.com.cn/wh_pj/index.shtml" },
  { name: "兴业银行", icon: "/banks/xingye.png", url: "https://www.cib.com.cn/cn/homepage/FinServ/Info/foreign.html" },
]

export interface BankQuote {
  name: string
  exchangeBuy: number | null
  cashBuy: number | null
  exchangeSell: number | null
  cashSell: number | null
  conversion: number | null
  publishedAt: string
}
export interface ReferenceRates {
  rates: Record<string, number>
  publishedAt: string
  nextUpdateAt: string
}
export interface ExchangeSnapshot<T> {
  data: T
  fetchedAt: number
  stale: boolean
}

const displayNames = new Intl.DisplayNames(["zh-CN"], { type: "currency" })
export function currencyName(code: string) {
  return displayNames.of(code) ?? code
}

// Rates are foreign currency units per ONE CNY, not bank quotes per 100 foreign units.
export function convertCurrency(amount: number, from: string, to: string, rates: Record<string, number>) {
  if (!Number.isFinite(amount) || amount < 0) return null
  const a = rates[from]
  const b = rates[to]
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null
  const result = amount / a * b
  return Number.isFinite(result) ? result : null
}

export function formatExchange(value: number | null) {
  return value === null ? "—" : value.toLocaleString("zh-CN", { maximumFractionDigits: 8 })
}
