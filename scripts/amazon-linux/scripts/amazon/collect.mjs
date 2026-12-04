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

async function newReleases(categories) {
  const queue = [...new Map(categories.map(({ item }) => [
    item.id,
    { ...item, url: `${newUrl}/${item.id}` },
  ])).values()]
  const results = new Map()
  let lastReported = 0
  while (queue.length) {
    const batch = queue.splice(0, 4)
    const values = await page.evaluate(collector.readRankPage, { kind: "tree", board: "new", limit: options.newRankLimit, batch })
    for (const [index, node] of batch.entries()) {
      const value = values[index]
      const prior = results.get(node.id)
      if (!prior || (!value.error && (value.products?.length ?? 0) >= (prior.products?.length ?? 0))) {
        results.set(node.id, value)
      }
      if ((value.error || value.missingRanks?.length) && (node.attempt ?? 0) < 2) {
        queue.push({ ...node, attempt: (node.attempt ?? 0) + 1 })
      }
    }
    if (results.size >= lastReported + 40) {
      lastReported = results.size
      console.log({ newReleaseCategories: results.size, remaining: queue.length })
    }
    await sleep(160)
  }
  const rows = []
  const issues = new Set()
  let failed = 0
  let full = 0
  for (const [id, result] of results) {
    if (!result.products?.length || result.missingRanks?.length) issues.add(id)
    if (result.error) failed++
    if (result.products?.length === options.newRankLimit) full++
  }
  for (const { item, path } of categories) {
    const result = results.get(item.id)
    for (const product of result?.products ?? []) {
      rows.push({ ...product, path, source: result.source, time: result.time, node: item.id })
    }
  }
  const issueDetails = Object.fromEntries([...issues].map((id) => {
    const result = results.get(id)
    return [id, { source: result.source ?? `${newUrl}/${id}`, reason: result.error ?? result.unavailable ?? "Official Amazon ranks incomplete", missingRanks: result.missingRanks ?? [] }]
  }))
  return { rows, issues: [...issues], issueDetails, failed, full }
}

async function bestSellers() {
  await page.goto(`${root.url}?language=en_US`, { waitUntil: "domcontentloaded", timeout: 24000 })
  await page.waitForSelector("[aria-label=\"Navigation Tree\"]", { timeout: 18000 })
  const queue = [{ ...root, depth: 1 }]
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
      for (const child of item.depth < 3 ? value.children ?? [] : []) {
        if (!known.has(child.id)) {
          known.add(child.id)
          queue.push({ ...child, depth: item.depth + 1 })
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
  const categories = []
  const issues = new Set()
  for (const parent of nodes.get("root").children) {
    const parentData = nodes.get(parent.id)
    if (parentData?.error || !parentData) issues.add(parent.id)
    for (const item of parentData?.children ?? []) {
      const path = [root.name, parent.name, item.name].join(" → ")
      categories.push({ item, path })
      const data = nodes.get(item.id)
      if (!data?.products?.length) issues.add(item.id)
      for (const product of data?.products ?? []) {
        rows.push({ ...product, path, source: item.url, time: data.time, node: item.id })
      }
    }
  }
  return { rows, categories, issues: [...issues], nodes: new Set(categories.map(({ item }) => item.id)).size }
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
  const deadline = Date.now() + (options.detailBudgetMs ?? 50 * 60_000)
  let persisted = Promise.resolve()
  async function work(p) {
    while (cursor < priorities.length && !ended && Date.now() < deadline) {
      const asin = priorities[cursor++]
      let detail
      try {
        await p.goto(`https://www.amazon.com/dp/${asin}`, { waitUntil: "domcontentloaded", timeout: 16000 })
        detail = await collector.waitForProductDetails(p, asin, Math.max(0, Math.min(20_000, deadline - Date.now())))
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
  const best = await bestSellers()
  const releases = await newReleases(best.categories)
  const issues = [...new Set([...best.issues, ...releases.issues])]
  const stats = { best: best.rows.length, new: releases.rows.length, newFullNodes: releases.full, nodes: best.nodes, noRankNodes: issues.length }
  console.log(stats)
  if (!options.sample && (best.nodes < options.previousNodes * 0.9
    || best.rows.length < options.previousBest * 0.9
    || releases.rows.length < options.previousNew * 0.9
    || !releases.rows.length
    || releases.failed > Math.max(4, best.nodes * 0.05))) {
    throw new Error("Amazon third-level category coverage below previous snapshot; publishing skipped")
  }
  await save("ranking.json", { best: best.rows, new: releases.rows, issues })
  await save("new-issues.json", releases.issueDetails)
  const coverage = await details(releases.rows, best.rows)
  console.log({ ...coverage, completed: true })
  await save("success.json", { ...stats, ...coverage })
} finally {
  await task.finish({ keep: [] })
}
