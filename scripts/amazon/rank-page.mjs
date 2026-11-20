import { setTimeout as delay } from "node:timers/promises"

export async function waitForProductDetails(page, asin, timeout = 20_000) {
  const start = Date.now()
  let detail
  while (true) {
    const current = await page.evaluate(readProductPage, asin)
    if (current.status === "ASIN 变体跳转") return current
    if (current.status === "匹配") {
      detail = {
        ...current,
        fields: { ...detail?.fields, ...current.fields },
        sprite: { ...detail?.sprite, ...current.sprite },
        bullets: current.bullets.length ? current.bullets : detail?.bullets ?? [],
      }
      const { fields, sprite } = detail
      if ((fields["date first available"] || sprite.上架时间)
        && (fields["package dimensions"] || fields["item package dimensions"] || sprite.包装尺寸)
        && (fields["package weight"] || fields["item package weight"] || sprite.包装重量)) {
        break
      }
    }
    const remaining = timeout - (Date.now() - start)
    if (remaining <= 0) return { ...(detail ?? current), detailWaitMs: Date.now() - start, detailTimedOut: true }
    await delay(Math.min(750, remaining))
  }
  return { ...detail, detailWaitMs: Date.now() - start, detailTimedOut: false }
}

export async function readRankPage(options) {
  const clean = value => value?.replace(/\s+/g, " ").trim() ?? ""
  function products(doc, max) {
    return [...doc.querySelectorAll(".zg-bdg-text")].flatMap((badge) => {
      const rank = Number(clean(badge.textContent).replace("#", ""))
      if (!rank || rank > max) return []
      const card = badge.closest("li") || badge.closest(".zg-grid-general-faceout")
      const links = [...(card?.querySelectorAll("a[href*=\"/dp/\"]") ?? [])]
      const link = links.find(item => clean(item.textContent).length > 15) || links[0]
      const asin = link?.getAttribute("href")?.match(/\/dp\/([A-Z0-9]{10})/)?.[1]
      const image = card?.querySelector("a[href*=\"/dp/\"] img") || card?.querySelector("img")
      const label = card?.querySelector("a[aria-label*=\"out of 5 star\"]")?.getAttribute("aria-label")
      const rating = label?.match(/([\d.]+) out of 5 stars?(?:,\s*([\d,]+) ratings?)?/)
      const price = links.map(item => clean(item.textContent)).find(item => /^\$[\d,.]+/.test(item))
        || clean(card?.querySelector(".p13n-sc-price,.a-price .a-offscreen")?.textContent)
      const title = clean(link?.textContent) || image?.alt
      if (!asin || !title) return []
      return [{ rank, asin, title, url: `https://www.amazon.com/dp/${asin}`, image: image?.getAttribute("data-src") || image?.getAttribute("src"), price, rating: rating?.[1], count: rating?.[2] }]
    })
  }
  if (options.kind === "screen") return { products: products(document, 100), time: new Date().toISOString() }
  async function read(node) {
    try {
      const response = await fetch(node.url, { signal: AbortSignal.timeout(10000) })
      if (!response.ok) return { error: `HTTP ${response.status}` }
      const doc = new DOMParser().parseFromString(await response.text(), "text/html")
      const active = doc.querySelector("[aria-label=\"Navigation Tree\"] [aria-current=\"page\"]")
      const pathname = new URL(response.url).pathname
      const isNew = /\/(?:new-releases|zgnr)\/home-garden(?:\/|$)/.test(pathname)
      if (isNew !== (options.board === "new")) return { error: "Ranking board mismatch" }
      const id = pathname.match(/\/(\d+)(?:\/|$)/)?.[1] || "root"
      const activeName = clean(active?.firstChild?.textContent)
      if (id !== node.id || !active) return { error: "Category mismatch" }
      if (options.board === "new" && activeName === "Any Department" && doc.title.startsWith("Amazon.com New Releases:")) {
        return { children: [], products: [], unavailable: "Outside the Home & Kitchen New Releases navigation" }
      }
      if (activeName !== node.name) return { error: "Category mismatch" }
      const group = active.closest("li").nextElementSibling?.querySelector(":scope > span > ul")
      const children = [...(group?.querySelectorAll(":scope > li > span > a") ?? [])].flatMap((link) => {
        const url = new URL(link.getAttribute("href"), response.url)
        const child = url.pathname.match(/\/(?:zgbs|bestsellers)\/home-garden\/(\d+)(?:\/|$)/)?.[1]
        return child ? [{ id: child, name: clean(link.textContent), url: url.origin + url.pathname.split("/ref=")[0] }] : []
      })
      return { children, products: products(doc, 3), time: new Date().toISOString() }
    } catch (error) {
      return { error: String(error) }
    }
  }
  return Promise.all(options.batch.map(read))
}

export function readProductPage(asin) {
  const clean = value => value?.replace(/[\u200E\u200F\u202A-\u202E]/g, "").replace(/\s+/g, " ").trim() ?? ""
  const current = document.querySelector("#ASIN")?.value || location.pathname.match(/\/dp\/([A-Z0-9]{10})/)?.[1]
  if (!document.querySelector("#productTitle")) return { status: "商品页未加载" }
  if (current !== asin) return { status: "ASIN 变体跳转", current }
  const fields = {}
  const accepted = /^(?:date first available|(?:item )?package (?:dimensions|weight)|item weight|power source|batteries required|voltage|wattage|age range description|target audience|target species|recommended uses for product|specific uses for product|special features?|occasion|season|material|room type|product dimensions|item dimensions [ldw] x [wlh](?: x h)?)$/i
  function add(key, value) {
    key = clean(key).replace(/\s*[:：]$/, "").toLowerCase()
    if (accepted.test(key) && clean(value)) fields[key] = clean(value).slice(0, 300)
  }
  for (const row of document.querySelectorAll("#prodDetails tr,#productOverview_feature_div tr,#productDetails_feature_div tr,#technicalSpecifications_feature_div tr")) {
    const cells = [...row.children].filter(node => node.matches("th,td"))
    if (cells.length >= 2) add(cells[0].textContent, cells[1].textContent)
  }
  for (const element of document.querySelectorAll("#detailBullets_feature_div li")) {
    const text = clean(element.textContent)
    const colon = text.indexOf(":")
    if (colon > 0) add(text.slice(0, colon), text.slice(colon + 1))
  }
  const keys = ["品牌", "卖家", "配送", "上架时间", "包装尺寸", "包装重量", "商品尺寸", "商品重量", "近30天销量(父体)", "近30天销量(子体)", "销售额", "均价", "FBA费用", "毛利率", "变体数", "全部流量词", "搜索推荐词", "自然搜索词", "广告流量词"]
  const sprite = {}
  const blocks = [...document.querySelectorAll(".listing-info-list")]
  // The extension separates its visible field labels with layout-generated line breaks.
  // eslint-disable-next-line unicorn/prefer-dom-node-text-content
  const raw = document.body.innerText
  const labels = new Map(blocks.map((node) => {
    // eslint-disable-next-line unicorn/prefer-dom-node-text-content
    const [label, ...values] = node.innerText.split("\n").map(clean).filter(Boolean)
    return [label?.replace(/[:：]$/, ""), values.join(" ")]
  }))
  const panelVisible = blocks.length > 0 || (/卖家精灵/.test(raw) && /上架时间|包装重量|包装尺寸|近30天销量/.test(raw))
  if (panelVisible) {
    for (const key of keys) {
      const escaped = key.replaceAll("(", "\\(").replaceAll(")", "\\)")
      const match = raw.match(new RegExp(`(?:^|\\n)[ \\t]*${escaped}[ \\t]*[:：][ \\t]*([^\\n]{1,160})`))
      const value = labels.get(key) || (key === "销售额" && labels.get("Listing销售额")) || clean(match?.[1])
      if (value && !/^\*+|^--$/.test(value)) sprite[key] = value
    }
  }

  const bullets = [...document.querySelectorAll("#feature-bullets li .a-list-item")].slice(0, 7).map(element => clean(element.textContent).slice(0, 400))
  return { status: "匹配", fields, sprite, bullets }
}
