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
        offer: { ...detail?.offer, ...current.offer },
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
  function newReleaseCategory(value) {
    const url = new URL(value)
    if (url.origin !== "https://www.amazon.com") return undefined
    const match = url.pathname.match(/^\/gp\/new-releases\/[a-z0-9-]+\/(\d+)\/?$/)
    return match ? { id: match[1], url: url.origin + url.pathname.replace(/\/$/, "") } : undefined
  }

  async function readNewRelease(url, id) {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const page = newReleaseCategory(response.url)
    if (page?.id !== id) throw new Error("New Releases response category ID mismatch")
    const doc = new DOMParser().parseFromString(await response.text(), "text/html")
    if (!doc.title.startsWith("Amazon.com New Releases:")
      || ![...doc.querySelectorAll("h1")].some(heading => clean(heading.textContent) === "Amazon Hot New Releases")) {
      throw new Error("Amazon New Releases page not confirmed")
    }
    const canonicalLink = doc.querySelector("link[rel=canonical]")?.getAttribute("href")
    const canonical = canonicalLink ? newReleaseCategory(new URL(canonicalLink, response.url).href) : undefined
    if (canonical?.id !== id) throw new Error("Amazon canonical category ID mismatch")
    return { doc, page, canonical }
  }

  function top3(doc) {
    const ranks = [...doc.querySelectorAll(".zg-bdg-text")].slice(0, 3).map(badge => Number(clean(badge.textContent).replace("#", "")))
    if (ranks.some((rank, index) => rank !== index + 1)) throw new Error("Invalid Amazon original ranks")
    const rows = products(doc, 3)
    const expected = ranks
    if (rows.length !== expected.length || rows.some((row, index) => row.rank !== expected[index])
      || new Set(rows.map(row => row.asin)).size !== rows.length) {
      throw new Error("Amazon top ranks were missing identifiable products")
    }
    return rows
  }

  function newReleaseRanks(doc, limit) {
    const rows = new Map(products(doc, limit).map(row => [row.rank, row]))
    const visibleRanks = [...doc.querySelectorAll(".zg-bdg-text")]
      .map(badge => Number(clean(badge.textContent).replace("#", "")))
      .filter(rank => Number.isInteger(rank) && rank >= 1 && rank <= limit)
    for (const element of doc.querySelectorAll("[data-client-recs-list]")) {
      let ranks
      try {
        ranks = JSON.parse(element.getAttribute("data-client-recs-list"))
      } catch {
        continue
      }
      if (!Array.isArray(ranks)) continue
      for (const entry of ranks) {
        const rank = Number(entry?.metadataMap?.["render.zg.rank"])
        const asin = entry?.id
        if (!Number.isInteger(rank) || rank < 1 || rank > limit || typeof asin !== "string" || !/^[A-Z0-9]{10}$/.test(asin)) continue
        const row = rows.get(rank)
        if (row && row.asin !== asin) throw new Error("Amazon ranking metadata disagrees with product card")
        if (!row) rows.set(rank, { rank, asin, url: `https://www.amazon.com/dp/${asin}` })
      }
    }
    const ranked = [...rows.values()].sort((a, b) => a.rank - b.rank)
    if (new Set(ranked.map(row => row.asin)).size !== ranked.length) throw new Error("Duplicate ASIN in Amazon original ranks")
    const nextPage = doc.querySelector("ul.a-pagination li.a-last a[href], a.s-pagination-next[href]")
    const lastRank = nextPage ? limit : Math.max(0, ...visibleRanks, ...rows.keys())
    const missingRanks = Array.from({ length: lastRank }, (_, index) => index + 1).filter(rank => !rows.has(rank))
    return { ranked, missingRanks }
  }

  async function readNewCategory(node) {
    let result = await readNewRelease(node.url, node.id)
    const official = result.canonical.url
    if (official !== result.page.url) result = await readNewRelease(official, node.id)
    if (result.page.url !== official || result.canonical.url !== official) throw new Error("Amazon canonical page did not resolve to itself")
    const { ranked, missingRanks } = options.limit === 50
      ? newReleaseRanks(result.doc, options.limit)
      : { ranked: top3(result.doc), missingRanks: [] }
    return {
      products: ranked,
      missingRanks,
      source: official,
      time: new Date().toISOString(),
      ...(!ranked.length && { unavailable: "Official Amazon page showed no ranks" }),
    }
  }

  async function read(node) {
    try {
      if (options.board === "new") return await readNewCategory(node)
      const response = await fetch(node.url, { signal: AbortSignal.timeout(10000) })
      if (!response.ok) return { error: `HTTP ${response.status}` }
      const doc = new DOMParser().parseFromString(await response.text(), "text/html")
      const active = doc.querySelector("[aria-label=\"Navigation Tree\"] [aria-current=\"page\"]")
      const pathname = new URL(response.url).pathname
      if (!/\/(?:bestsellers|zgbs)\/home-garden(?:\/|$)/.test(pathname)) return { error: "Ranking board mismatch" }
      const id = pathname.match(/\/(\d+)(?:\/|$)/)?.[1] || "root"
      const activeName = clean(active?.firstChild?.textContent)
      if (id !== node.id || !active) return { error: "Category mismatch" }
      if (activeName !== node.name) return { error: "Category mismatch" }
      const group = active.closest("li").nextElementSibling?.querySelector(":scope > span > ul")
      const children = [...(group?.querySelectorAll(":scope > li > span > a") ?? [])].flatMap((link) => {
        const url = new URL(link.getAttribute("href"), response.url)
        const child = url.pathname.match(/\/(?:zgbs|bestsellers)\/home-garden\/(\d+)(?:\/|$)/)?.[1]
        return child ? [{ id: child, name: clean(link.textContent), url: url.origin + url.pathname.split("/ref=")[0] }] : []
      })
      return { children, products: node.depth === 3 ? top3(doc) : [], time: new Date().toISOString() }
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
  const productPanel = document.querySelector("#seller-sprite-extension-quick-view-listing")
  // Use only the plugin's visible current-ASIN panel, excluding variant and recommendation tables.
  // eslint-disable-next-line unicorn/prefer-dom-node-text-content
  const panelText = productPanel?.innerText ?? ""
  const spriteAsin = panelText.match(/(?:^|\n)\s*ASIN\s*[:：]\s*([A-Z0-9]{10})\b/)
  if (spriteAsin?.[1] === asin) {
    const ratingSummary = panelText.match(/(?:^|\n)\s*评分\s*[（(]\s*评分数\s*[）)]\s*[:：]\s*([0-5](?:\.\d+)?)\s*[（(]\s*([\d,]+)\s*[）)]/)
    if (ratingSummary && Number(ratingSummary[1]) <= 5) {
      sprite.评分 = ratingSummary[1]
      sprite.评分数 = ratingSummary[2]
    }
    const date = panelText.match(/(?:^|\n)\s*上架时间\s*[:：]\s*(\d{4}-\d{2}-\d{2})\b/)
    if (date) sprite.上架时间 = date[1]
  }
  const offer = {}
  const priceNode = document.querySelector(
    "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen, #corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen",
  )
  const price = clean(priceNode?.textContent)
  if (/^\$\d[\d,]*(?:\.\d{2})?$/.test(price)) offer.price = price
  const stars = document.querySelector("#acrPopover")
  const reviewCount = document.querySelector("#acrCustomerReviewText")
  const rating = clean(stars?.getAttribute("title") || stars?.textContent).match(/^([0-5](?:\.\d+)?) out of 5 stars?\b/)
  const count = clean(reviewCount?.textContent).match(/^\(?([\d,]+)(?: (?:global )?ratings?)?\)?$/i)
  if (rating && Number(rating[1]) <= 5) offer.rating = rating[1]
  if (count) offer.count = count[1]
  return { status: "匹配", title: clean(document.querySelector("#productTitle")?.textContent), offer, fields, sprite, bullets }
}
