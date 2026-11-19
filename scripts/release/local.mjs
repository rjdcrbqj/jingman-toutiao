import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, open, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { isManagedProduction, releasePipeline, rollbackTarget, safeTrackedPaths } from "./core.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const config = JSON.parse(await readFile(join(root, "release.config.json"), "utf8"))
const storage = resolve(root, "../backup/releases")
const out = join(root, "dist/output/public")
const gh = existsSync("D:/app/GitHubCLI/bin/gh.exe") ? "D:/app/GitHubCLI/bin/gh.exe" : "gh"
const pnpm = join(root, "node_modules/pnpm/bin/pnpm.cjs")
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js")
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_WRITE_LOGS: "false", CF_PAGES: "1", CLOUDFLARE_ACCOUNT_ID: config.accountID }
const stamp = () => new Date().toISOString().replace(/[-:.]/g, "")
let logFile
async function command(file, args, { secret = false, live = false } = {}) {
  return new Promise((accept, reject) => {
    const child = spawn(file, args, { cwd: root, env, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (b) => {
      stdout += b
      if (live && !secret) process.stdout.write(b)
    })
    child.stderr.on("data", (b) => {
      stderr += b
      if (live && !secret) process.stderr.write(b)
    })
    child.on("error", () => reject(new Error("无法启动工具，请检查Node.js、Git、GitHub CLI及依赖是否已安装")))
    child.on("close", async (code) => {
      if (logFile && !secret) await writeFile(logFile, stdout + stderr, { flag: "a" })
      if (code) reject(new Error(secret ? "Cloudflare登录已失效，请重新登录后重试" : `${args[0] || file} 执行失败（${code}），详情见 ${logFile || "窗口输出"}`))
      else accept(stdout.trim())
    })
  })
}
const git = (...args) => command("git", args)
const github = (...args) => command(gh, args)
const wr = (...args) => command(process.execPath, [wrangler, ...args])
const pn = (...args) => command(process.execPath, [pnpm, ...args], { live: true })
const jsonFile = async (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" })
const hash = async file => createHash("sha256").update(await readFile(file)).digest("hex")
let authorization
async function authenticate() {
  // Refresh through the public CLI. Never log or persist the captured credentials.
  await command(process.execPath, [wrangler, "whoami", "--json"], { secret: true })
  const auth = JSON.parse(await command(process.execPath, [wrangler, "auth", "token", "--json"], { secret: true }))
  authorization = auth.token ? { Authorization: `Bearer ${auth.token}` } : { "X-Auth-Key": auth.key, "X-Auth-Email": auth.email }
}
async function api(path = "", method = "GET") {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${config.accountID}/pages/projects/${config.project}${path}`, {
    method,
    headers: authorization,
    signal: AbortSignal.timeout(60000),
  })
  const data = await response.json()
  if (!response.ok || !data.success) throw new Error(`Cloudflare请求失败（HTTP ${response.status}，代码${data.errors?.map(e => e.code).join(",") || "unknown"}）`)
  return data.result
}
function brief(d) {
  return { id: d.id, sha: d.deployment_trigger?.metadata?.commit_hash, url: d.url, environment: d.environment }
}
async function active() {
  const d = (await api()).canonical_deployment
  if (!d?.id) throw new Error("未找到当前正式部署，已停止")
  return brief(d)
}
async function assertPrivateBackup() {
  if (await git("remote", "get-url", config.remote) !== `https://github.com/${config.repository}.git`)
    throw new Error("备份地址不匹配，已停止")
  if (!(JSON.parse(await github("api", `repos/${config.repository}`))).private)
    throw new Error("备份仓库必须是私有仓库")
  if ((JSON.parse(await github("api", `repos/${config.repository}/actions/permissions`))).enabled)
    throw new Error("请先关闭备份仓库的Actions，避免触发上游自动发布")
}
async function clean(sha) {
  if (await git("status", "--porcelain")) throw new Error("还有未提交的开发改动，请先完成检查并提交这一版，再双击操作")
  if (await git("rev-parse", "HEAD") !== sha) throw new Error("源码已改变，请重新操作")
}
async function backup(sha, version, dir, artifact) {
  await assertPrivateBackup()
  safeTrackedPaths((await git("ls-tree", "-r", "--name-only", sha)).split("\n"))
  const source = join(dir, "source.zip")
  await git("archive", "--format=zip", `--output=${source}`, sha)
  const manifest = {
    version,
    sha,
    createdAt: new Date().toISOString(),
    kind: artifact ? "tested-build" : "source-only",
    sourceSHA256: await hash(source),
    artifactSHA256: artifact ? await hash(artifact) : undefined,
    project: config.project,
    productionDatabaseID: config.productionDatabaseID,
    previewDatabaseID: config.previewDatabaseID,
    baseline: sha === config.baseline.sourceSHA ? config.baseline : undefined,
    note: "不含登录凭据和数据库。旧版本标签不覆盖。原线上构建包未留存，基线通过原Cloudflare部署恢复。",
  }
  const manifestFile = join(dir, "manifest.json")
  const notes = join(dir, "notes.md")
  await jsonFile(manifestFile, manifest)
  await writeFile(notes, `京漫跨境沙龙逐版备份\n\n源码：${sha}\n类型：${manifest.kind}\n\n源码和构建包不含数据库；私密运行配置另在Cloudflare管理。\n`)
  await git("tag", "-a", version, sha, "-m", `京漫跨境沙龙版本 ${version}`)
  await git("-c", "http.version=HTTP/1.1", "push", config.remote, `refs/tags/${version}`)
  if (!(await git("ls-remote", config.remote, `refs/tags/${version}^{}`)).startsWith(sha))
    throw new Error("远端版本校验失败，已停止")
  await github("release", "create", version, "--repo", config.repository, "--verify-tag", "--title", version, "--notes-file", notes, source, manifestFile, ...(artifact ? [artifact] : []))
  const release = JSON.parse(await github("release", "view", version, "--repo", config.repository, "--json", "assets,url"))
  if (release.assets.length !== (artifact ? 3 : 2)) throw new Error("GitHub归档文件数不符合预期，停止发布")
  console.log(`已备份：${release.url}`)
}
async function record(version, dir, data) {
  const file = join(dir, `receipt-${stamp()}.json`)
  await jsonFile(file, { ...data, version, createdAt: new Date().toISOString() })
  try {
    await github("release", "upload", version, file, "--repo", config.repository)
  } catch {
    console.log(`发布记录已保存本机；GitHub补传失败，请保留：${file}`)
  }
}
async function database() {
  const dir = resolve(root, "../backup/database")
  await mkdir(dir, { recursive: true })
  const file = join(dir, `production-${stamp()}.sql`)
  console.log("正在单独导出正式数据库（建议低峰使用；大库导出期间可能暂时影响数据库查询，只保存本机）…")
  await wr("d1", "export", config.productionDatabase, "--remote", `--output=${file}`)
  if ((await readFile(file)).length < 20) throw new Error("数据库备份为空，已停止")
  return file
}
async function checkpoint() {
  console.log("正在记录正式数据库云端恢复点（不执行完整导出）…")
  const data = JSON.parse(await wr("d1", "time-travel", "info", config.productionDatabase, "--json"))
  if (!data.bookmark) throw new Error("未取得数据库恢复点，停止发布")
  const result = { kind: "time-travel", databaseID: config.productionDatabaseID, bookmark: data.bookmark, createdAt: new Date().toISOString(), note: "恢复点有效期取决于Cloudflare账户方案；完整导出另在本机保存。" }
  const dir = resolve(root, "../backup/database")
  await mkdir(dir, { recursive: true })
  await jsonFile(join(dir, `checkpoint-${stamp()}.json`), result)
  return result
}
async function validateConfiguration() {
  const project = await api()
  const prod = project.deployment_configs?.production
  const preview = project.deployment_configs?.preview
  if (project.production_branch !== config.productionBranch) throw new Error("正式分支配置不匹配")
  if (prod?.d1_databases?.NEWSNOW_DB?.id !== config.productionDatabaseID || preview?.d1_databases?.NEWSNOW_DB?.id !== config.previewDatabaseID || config.productionDatabaseID === config.previewDatabaseID)
    throw new Error("正式/预览数据库隔离检查未通过")
  const toml = await readFile(join(root, "wrangler.toml"), "utf8")
  const prodToml = toml.split("[env.preview")[0]
  const previewToml = toml.slice(prodToml.length)
  if (!prodToml.includes(config.productionDatabaseID) || !previewToml.includes(config.previewDatabaseID)
    || !prodToml.includes(`ACCOUNT_ENABLED = "${config.productionAccountEnabled}"`)
    || !previewToml.includes(`https://${config.previewBranch}.${config.project}.pages.dev`)) {
    throw new Error("本机部署配置与已批准的正式/预览配置不一致")
  }
}
async function smoke(d, asset) {
  const base = d.environment === "production" ? config.productionURL : d.url
  console.log(`正在检查页面和接口：${base}`)
  async function get(path) {
    const r = await fetch(`${base + path + (path.includes("?") ? "&" : "?")}release_check=${Date.now()}`, {
      signal: AbortSignal.timeout(25000),
      headers: { "Cache-Control": "no-cache" },
    })
    if (!r.ok) throw new Error(`页面/接口检查未通过：${path} HTTP ${r.status}`)
    return r
  }
  let last
  for (let i = 0; i < 6; i++) {
    try {
      const html = await (await get("/")).text()
      if (!html.includes("京漫跨境沙龙") || !html.includes(asset)) throw new Error("页面版本或品牌不匹配")
      await get(asset)
      const conf = await (await get("/api/account/config")).json()
      if (!conf.methods || (d.environment === "production" && conf.enabled !== config.productionAccountEnabled))
        throw new Error("账号配置检查未通过")
      return
    } catch (e) {
      last = e
      await new Promise(resolve => setTimeout(resolve, 4000))
    }
  }
  throw last
}
async function deploy(sha, branch, directory) {
  const started = Date.now() - 5000
  await wr("pages", "deploy", directory, "--project-name", config.project, "--branch", branch, "--commit-hash", sha, "--commit-message", `Jingman release ${sha.slice(0, 8)}`, "--commit-dirty=false")
  const environment = branch === config.productionBranch ? "production" : "preview"
  const list = await api(`/deployments?env=${environment}&per_page=25`)
  const matches = list.filter(d => d.environment === environment && d.deployment_trigger?.metadata?.commit_hash === sha && d.deployment_trigger?.metadata?.branch === branch && Date.parse(d.created_on) >= started && d.latest_stage?.status === "success")
  if (matches.length !== 1) throw new Error("无法唯一确认本次部署，已停止")
  return brief(matches[0])
}
async function rollback(id) {
  rollbackTarget(await api(`/deployments/${id}`), (await active()).id, config.project)
  await api(`/deployments/${id}/rollback`, "POST")
  if ((await active()).id !== id) throw new Error("恢复后的正式版本不匹配")
  console.log(`已恢复部署：${id}`)
}
async function chooseRollback() {
  const current = await active()
  const list = []
  for (let page = 1; ; page++) {
    const batch = await api(`/deployments?env=production&per_page=25&page=${page}`)
    list.push(...batch)
    if (batch.length < 25) break
  }
  const choices = list.filter(d => d.id !== current.id && isManagedProduction(d, config.baseline.deploymentID))
  if (!choices.length) throw new Error("暂无可恢复的旧版")
  choices.forEach((d, i) => console.log(`${i + 1}. ${d.created_on}  ${d.id.slice(0, 8)}  ${(d.deployment_trigger?.metadata?.commit_hash || "").slice(0, 8)}`))
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const value = await rl.question("输入要恢复的版本序号（留空取消）：")
  rl.close()
  if (!value.trim()) return
  if (!/^[1-9]\d*$/.test(value) || !choices[Number(value) - 1]) throw new Error("版本序号无效")
  if ((await active()).id !== current.id) throw new Error("正式站已有更新，请重新选择")
  const target = choices[Number(value) - 1]
  await rollback(target.id)
  const html = await (await fetch(config.productionURL, { signal: AbortSignal.timeout(25000) })).text()
  if (!html.includes("京漫跨境沙龙") && !html.includes("京漫头条")) throw new Error("版本已恢复，页面检查失败，请检查Cloudflare")
  await jsonFile(join(storage, `rollback-${stamp()}.json`), { before: current.id, restored: target.id, createdAt: new Date().toISOString() })
}
async function treeDigest(dir) {
  const h = createHash("sha256")
  async function walk(folder) {
    for (const item of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = join(folder, item.name)
      h.update(file.slice(dir.length).replaceAll("\\", "/"))
      if (item.isDirectory()) await walk(file)
      else if (item.isFile()) h.update(await readFile(file))
      else throw new Error("构建包含不支持的文件类型")
    }
  }
  await walk(dir)
  return h.digest("hex")
}
async function main() {
  const mode = process.argv[2] || "status"
  await mkdir(storage, { recursive: true })
  let lock
  try {
    lock = await open(join(storage, ".operation.lock"), "wx")
  } catch {
    throw new Error("已有备份/发布操作在运行，请勿重复打开；若上次窗口异常关闭，按说明处理锁文件")
  }
  await lock.writeFile(String(process.pid))
  try {
    if (mode === "backup") {
      const requested = process.argv[3] || "HEAD"
      const sha = await git("rev-parse", "--verify", `${requested}^{commit}`)
      if (requested === "HEAD") await clean(sha)
      const version = `jingman-${stamp()}-${sha.slice(0, 8)}`
      const dir = join(storage, version)
      await mkdir(dir)
      logFile = join(dir, "operation.log")
      await backup(sha, version, dir)
      return
    }
    await authenticate()
    if (mode === "status") {
      const d = await active()
      await validateConfiguration()
      console.log(JSON.stringify({ repository: config.repository, production: d, previewDatabaseIsolated: true }, null, 2))
    } else if (mode === "database") {
      console.log(`备份已保存：${await database()}`)
    } else if (mode === "checkpoint") {
      console.log(JSON.stringify(await checkpoint(), null, 2))
    } else if (mode === "rollback") {
      await chooseRollback()
    } else if (["preview", "publish"].includes(mode)) {
      const sha = await git("rev-parse", "HEAD")
      await clean(sha)
      await validateConfiguration()
      const version = `jingman-${stamp()}-${sha.slice(0, 8)}`
      const dir = join(storage, version)
      await mkdir(dir)
      logFile = join(dir, "operation.log")
      let artifact
      let artifactHash
      let expectedAsset
      let expectedDigest
      const deploymentDirectory = join(dir, "site")
      async function unchanged() {
        if (await hash(artifact) !== artifactHash || await treeDigest(deploymentDirectory) !== expectedDigest) throw new Error("已检查的构建包发生改变，停止发布")
        await clean(sha)
      }
      const tests = (await readdir(join(root, "test"))).filter(f => /^account-.*\.test\.ts$/.test(f)).map(f => `test/${f}`)
      const result = await releasePipeline({
        current: active,
        check: async () => {
          console.log("正在检查类型、发布保护与功能回归…")
          await command(process.execPath, ["--test", "scripts/release/core.test.mjs"], { live: true })
          await pn("run", "typecheck")
          await pn("exec", "vitest", "run", ...tests, "test/portal.test.ts", "test/commerce.test.ts", "test/amz123.test.ts", "test/nowcoder.test.ts", "test/xiaoyuzhou.test.ts", "test/topic.test.ts", "test/topic-search.test.ts", "test/topic-client.test.ts", "test/topic-web-search.test.ts", "test/topic-rsshub.test.ts", "test/crossborder-sources.test.ts", "test/crossborder-parsers.test.ts", "test/policy.test.ts", "test/intelligence-content.test.ts", "test/intelligence.test.ts", "test/intelligence-api.test.ts", "test/intelligence-routing.test.ts", "test/retired-sources.test.ts", "test/source-cache.test.ts", "test/browser-news-cache.test.ts", "test/exchange.test.ts", "test/exchange-api.test.ts")
        },
        build: async () => {
          console.log("正在生成正式构建包…")
          await pn("run", "build")
          // Only discard generator CRLF changes after proving there is no semantic diff.
          if (await git("diff", "--ignore-space-at-eol", "--exit-code").then(() => true, () => false)) {
            // diff-files includes stat/line-ending dirtiness that diff --name-only omits.
            const changed = (await git("diff-files", "--name-only")).split(/\r?\n/).filter(Boolean)
            if (changed.length && changed.every(f => ["shared/pinyin.json", "shared/sources.json", "shared/updated-sources.ts", "src/routeTree.gen.ts"].includes(f)))
              await git("restore", "--", ...changed)
          }
          await clean(sha)
          expectedAsset = (await readFile(join(out, "index.html"), "utf8")).match(/\/assets\/index-[\w-]+\.js/)?.[0]
          if (!expectedAsset) throw new Error("未找到首页脚本")
          artifact = join(dir, "site.tar.gz")
          await command("tar", ["-czf", artifact, "-C", out, "."])
          artifactHash = await hash(artifact)
          expectedDigest = await treeDigest(out)
          await mkdir(deploymentDirectory)
          await command("tar", ["-xzf", artifact, "-C", deploymentDirectory])
          if (await treeDigest(deploymentDirectory) !== expectedDigest) throw new Error("构建包解压校验失败")
        },
        backup: () => backup(sha, version, dir, artifact),
        preview: async () => {
          await unchanged()
          return deploy(sha, config.previewBranch, deploymentDirectory)
        },
        smoke: d => smoke(d, expectedAsset),
        database: checkpoint,
        publish: async () => {
          await unchanged()
          await validateConfiguration()
          return deploy(sha, config.productionBranch, deploymentDirectory)
        },
        rollback,
        record: d => record(version, dir, d),
      }, { mode, sha })
      console.log(result.status === "published" ? "正式发布成功。" : `预览通过，正式网站未改变。预览：${result.preview.url}`)
    } else {
      throw new Error("未知操作")
    }
  } finally {
    await lock.close()
    await rm(join(storage, ".operation.lock"))
  }
}
main().catch((e) => {
  console.error(`操作未完成：${e.message}`)
  process.exitCode = 1
})
