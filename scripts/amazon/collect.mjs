/* global taskSpace */
const fs = await import("node:fs/promises")
const { join } = await import("node:path")
const options = globalThis.amazonRankingJob
const task = await taskSpace("京漫头条 Amazon 每日榜单")
const page = task.page("p1")
const root = { id: "root", name: "Home & Kitchen", url: "https://www.amazon.com/gp/bestsellers/home-garden" }
const newUrl = "https://www.amazon.com/gp/new-releases/home-garden"
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
const collector = await import("./rank-page.mjs")

async function save(name, value) {
  const file = join(options.directory, name)
  await fs.writeFile(`${file}.tmp`, JSON.stringify(value))
  await fs.rename(`${file}.tmp`, file)
}

async function newReleases() {
  const result = []
  for (const number of [1, 2]) {
    const url = number === 1 ? newUrl : `${newUrl}?pg=2`
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 24000 })
    await page.waitForSelector(".zg-bdg-text", { timeout: 18000 })
    await page.evaluate(async () => {
      for (let i = 0; i < 15 && document.querySelectorAll(".zg-bdg-text").length < 50; i++) {
        const badges = document.querySelectorAll(".zg-bdg-text")
        badges[badges.length - 1]?.scrollIntoView({ block: "center", behavior: "instant" })
        if (i % 2) window.scrollBy(0, innerHeight)
        await new Promise(resolve => setTimeout(resolve, 750))
      }
    })
    const board = await page.evaluate(collector.readRankPage, { kind: "screen", url })
    const expected = Array.from({ length: 50 }, (_, index) => index + 1 + (number - 1) * 50)
    const rows = board.products.filter(row => expected.includes(row.rank))
    if (rows.length !== 50 || rows.some((row, index) => row.rank !== expected[index])) {
      throw new Error(`New Releases returned incomplete ranks on page ${number}: ${rows.length}`)
    }
    result.push(...rows.map(row => ({ ...row, path: root.name, source: url, time: board.time, node: "" })))
  }
  return result
}

async function bestSellers() {
  await page.goto(root.url, { waitUntil: "domcontentloaded", timeout: 24000 })
  await page.waitForSelector("[aria-label=\"Navigation Tree\"]", { timeout: 18000 })
  const queue = [root]
  const known = new Set(["root"])
  const nodes = new Map()
  let badBatches = 0
  let lastReported = 0
  while (queue.length) {
    const batch = queue.splice(0, 4)
    const results = await page.evaluate(collector.readRankPage, { kind: "tree", batch })
    badBatches = results.every(result => result.error) ? badBatches + 1 : 0
    if (badBatches >= 5) throw new Error("Amazon category pages failed repeatedly")
    for (const [i, value] of results.entries()) {
      const item = batch[i]
      if (value.error && (item.attempt ?? 0) < 2) {
        queue.push({ ...item, attempt: (item.attempt ?? 0) + 1 })
        continue
      }
      nodes.set(item.id, value)
      for (const child of value.children ?? []) {
        if (!known.has(child.id)) {
          known.add(child.id)
          queue.push(child)
        }
      }
    }
    if (options.sample && nodes.get("root") && nodes.size >= 5) break
    if (nodes.size >= lastReported + 100) {
      lastReported = nodes.size
      const progress = { categories: nodes.size, remaining: queue.length }
      await save("progress.json", progress)
      console.log(progress)
    }
    await sleep(160)
  }
  if (!nodes.get("root")?.children?.length) throw new Error("Home & Kitchen category tree missing")
  const rows = []
  const issues = new Set()
  function walk(item, names, ids) {
    if (ids.includes(item.id)) return
    const data = nodes.get(item.id)
    if (!data || data.error || !data.products?.length) issues.add(item.id)
    if (!data || data.error) return
    const path = [...names, item.name]
    for (const product of data.products) {
      rows.push({ ...product, path: path.join(" → "), source: item.url, time: data.time, node: item.id })
    }
    for (const child of data.children) walk(child, path, [...ids, item.id])
  }
  for (const child of nodes.get("root").children) walk(child, [root.name], ["root"])
  return { rows, issues: [...issues], nodes: known.size - 1 }
}

async function details(releases, best) {
  const source = (options.sample || options.trial) ? ["B08QRFZ6TH", "B08CRPWQHB"] : [...new Set([...releases, ...best].map(row => row.asin))]
  const cache = new Map(Object.entries(options.previous ?? {}))
  const now = Date.now()
  const priorities = source
    .filter(asin => now - (cache.get(asin)?.checked ?? 0) > 20 * 3_600_000)
    .filter(asin => options.sample || now - (cache.get(asin)?.complete ?? 0) > 14 * 86_400_000)
    .sort((left, right) => Number(cache.has(left)) - Number(cache.has(right)))
  const result = {}
  const pages = [page]
  if (!options.sample && !options.trial && priorities.length > 1) {
    try {
      pages.push(await task.newPage())
    } catch { /* Continue with the first tab. */ }
  }
  let cursor = 0
  let consecutiveFailures = 0
  let consecutiveMissingPlugin = 0
  let ended = false
  const deadline = Date.now() + 50 * 60_000
  let persisted = Promise.resolve()
  async function work(p) {
    while (cursor < priorities.length && !ended && Date.now() < deadline) {
      const asin = priorities[cursor++]
      let detail
      try {
        await p.goto(`https://www.amazon.com/dp/${asin}`, { waitUntil: "domcontentloaded", timeout: 16000 })
        for (let attempt = 0; attempt < 8; attempt++) {
          detail = await p.evaluate(collector.readProductPage, asin)
          if (detail.status === "ASIN 变体跳转") break
          if (detail.status === "匹配" && detail.sprite?.上架时间 && detail.sprite?.包装尺寸 && detail.sprite?.包装重量) break
          await sleep(500)
        }
      } catch (error) {
        detail = { status: String(error).slice(0, 120) }
      }
      if (detail?.status === "匹配") {
        consecutiveFailures = 0
        consecutiveMissingPlugin = Object.keys(detail.sprite ?? {}).length ? 0 : consecutiveMissingPlugin + 1
      } else {
        consecutiveFailures++
      }
      result[asin] = { ...detail, time: new Date().toISOString() }
      if (consecutiveFailures >= 8) ended = true
      if (cursor % 20 === 0) {
        persisted = persisted.then(() => save("details.json", result))
        await persisted
        console.log({ details: Object.keys(result).length, total: priorities.length, consecutiveMissingPlugin })
      }
      await sleep(350)
    }
  }
  await Promise.all(pages.map(work))
  await persisted
  await save("details.json", result)
  return { attempted: Object.keys(result).length, matched: Object.values(result).filter(item => item.status === "匹配").length, sprite: Object.values(result).filter(item => Object.keys(item.sprite ?? {}).length).length, pending: priorities.length - Object.keys(result).length }
}

try {
  console.log({ taskSpace: task.spaceId, mode: options.sample ? "sample" : "daily", rankingConcurrency: 4 })
  const releases = await newReleases()
  const best = await bestSellers()
  const stats = { best: best.rows.length, new: releases.length, nodes: best.nodes, noRankNodes: best.issues.length }
  console.log(stats)
  if (!options.sample && (best.nodes < options.previousNodes * 0.9
    || best.rows.length < options.previousBest * 0.9
    || best.issues.length > Math.max(12, best.nodes * 0.01))) {
    throw new Error("Home & Kitchen coverage below previous snapshot; publishing skipped")
  }
  await save("ranking.json", { best: best.rows, new: releases, issues: best.issues })
  const coverage = await details(releases, best.rows)
  console.log({ ...coverage, completed: true })
  await save("success.json", { ...stats, ...coverage })
} finally {
  await task.finish({ keep: [] })
}
