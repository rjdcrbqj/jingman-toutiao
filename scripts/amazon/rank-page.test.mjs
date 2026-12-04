import assert from "node:assert/strict"
// eslint-disable-next-line test/no-import-node-test
import { test } from "node:test"
import { chromium } from "playwright-core"

import { readProductPage, readRankPage } from "./rank-page.mjs"

const url = "https://www.amazon.com/gp/new-releases/home-garden/1234567"
const asin = rank => `B${String(rank).padStart(9, "0")}`

test("new releases takes 1–50 from Amazon ranking metadata and keeps visible card details", async () => {
  const browser = await chromium.launch({ executablePath: process.env.AMAZON_TEST_CHROME })
  try {
    const page = await browser.newPage()
    const metadata = JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ id: asin(i + 1), metadataMap: { "render.zg.rank": String(i + 1) } })))
    await page.route("https://www.amazon.com/**", route => route.fulfill({ contentType: "text/html", body:
      `<title>Amazon.com New Releases: Test</title><link rel="canonical" href="${url}"><h1>Amazon Hot New Releases</h1>`
      + `<li><span class="zg-bdg-text">#1</span><a href="/dp/${asin(1)}">Verified title in the card</a></li>`
      + `<div data-client-recs-list='${metadata}'></div>` }))
    await page.goto("https://www.amazon.com/")
    const result = await page.evaluate(readRankPage, { kind: "tree", board: "new", limit: 50, batch: [{ id: "1234567", url }] })
    assert.equal(result[0].products.length, 50)
    assert.equal(result[0].products[0].title, "Verified title in the card")
    assert.equal(result[0].products.at(-1).asin, asin(50))
    assert.equal(result[0].products.at(-1).title, undefined)
    assert.deepEqual(result[0].missingRanks, [])
  } finally {
    await browser.close()
  }
})

test("uses the current product offer and reviews when the ASIN matches", async () => {
  const browser = await chromium.launch({ executablePath: process.env.AMAZON_TEST_CHROME })
  try {
    const page = await browser.newPage()
    const id = asin(1)
    await page.route("https://www.amazon.com/**", route => route.fulfill({ contentType: "text/html; charset=utf-8", body:
      `<input id="ASIN" value="${id}"><h1 id="productTitle">Fixture</h1>`
      + `<div id="corePriceDisplay_desktop_feature_div"><span class="a-price a-text-price"><span class="a-offscreen">$49.99</span></span>`
      + `<span class="a-price"><span class="a-offscreen">$33.99</span></span></div>`
      + `<span id="acrPopover" title="4.3 out of 5 stars"></span><span id="acrCustomerReviewText">(1,052)</span>`
      + `<div id="prodDetails"><table><tr><th>Date First Available</th><td>October 21, 2026</td></tr></table></div>`
      + `<div id="seller-sprite-extension-quick-view-listing">ASIN:${id
      }<br>评分(评分数):<br>4.0 (9)<br>上架时间:2026-10-03 (60天)新品</div>` }))
    await page.goto(`https://www.amazon.com/dp/${id}`)
    const detail = await page.evaluate(readProductPage, id)
    assert.deepEqual(detail.offer, { price: "$33.99", rating: "4.3", count: "1,052" })
    assert.equal(detail.fields["date first available"], "October 21, 2026")
    assert.deepEqual(detail.sprite, { 评分: "4.0", 评分数: "9", 上架时间: "2026-10-03" })
    const different = await page.evaluate(readProductPage, asin(2))
    assert.equal(different.offer, undefined)
  } finally {
    await browser.close()
  }
})
