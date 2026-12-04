import { spawnSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"
import { prunePublishedDay } from "./retention.mjs"

const here = fileURLToPath(new URL(".", import.meta.url))
const root = resolve(here, "../..")
const [configPath, flag] = process.argv.slice(2)
const config = JSON.parse(readFileSync(configPath, "utf8"))
config.directory = resolve(root, config.directory)
for (const board of ["best", "new"]) config.seed[board] = resolve(root, config.seed[board])
const timezone = "Asia/Shanghai"
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date())
const trial = flag === "--preview"
const localOnly = flag === "--local-only" || config.localOnly === true
const newRankLimit = 50
const logs = join(config.directory, "runs")
mkdirSync(logs, { recursive: true })
const lock = join(config.directory, "daily.lock")
let fd
try {
  fd = openSync(lock, "wx")
} catch (error) {
  if (error.code !== "EEXIST") throw error
  const previous = Number(readFileSync(lock, "utf8"))
  if (!Number.isInteger(previous) || previous <= 0) throw error
  try {
    process.kill(previous, 0)
    throw error
  } catch (probe) {
    if (probe.code !== "ESRCH") throw probe
  }
  rmSync(lock)
  fd = openSync(lock, "wx")
}
writeFileSync(fd, String(process.pid))
closeSync(fd)

const run = join(logs, new Date().toISOString().replace(/[:.]/g, "-"))
mkdirSync(run)
const log = openSync(join(run, "run.log"), "a")
const state = join(config.directory, "latest.json")
const pending = join(config.directory, "pending-publication.json")
const browser = config.chrome ? "chrome" : "ego"
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js")
const env = { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONPATH: config.pythonLibraries ?? process.env.PYTHONPATH }
const options = { cwd: root, env, windowsHide: true, stdio: ["ignore", log, log] }
function report(value) {
  writeFileSync(log, `${new Date().toISOString()} ${value}\n`)
}
function execute(program, args, capture = false, timeout = 0, childEnv = env) {
  const base = { ...options, timeout, env: childEnv }
  const result = spawnSync(program, args, capture ? { ...base, encoding: "utf8", stdio: ["ignore", "pipe", log] } : base)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${program} exited with ${result.status}`)
  return result.stdout
}

function checkStorage() {
  try {
    const limits = JSON.parse(readFileSync(join(root, "shared/amazon-rankings-storage.json"), "utf8"))
    const usage = JSON.parse(execute(process.execPath, [wrangler, "d1", "info", "NEWSNOW_DB", "--json"], true, 30_000))
    const bytes = usage.database_size
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("D1 did not report its size")
    if (bytes * 100 >= limits.limitBytes * limits.warningPercent) {
      const message = "D1 storage warning: usage threshold reached"
      report(message)
      console.error(message)
    }
  } catch (error) {
    report(`Storage check failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function publicationFiles(directory) {
  return {
    best: join(directory, `Amazon美国站家居三级类目畅销榜_${day}.xlsx`),
    releases: join(directory, `Amazon美国站家居三级类目新品榜_${day}.xlsx`),
    sql: join(directory, "snapshot.sql"),
  }
}

function saveAtomic(file, data) {
  writeFileSync(`${file}.tmp`, JSON.stringify(data))
  renameSync(`${file}.tmp`, file)
}

function pendingForToday() {
  if (trial || !existsSync(pending)) return undefined
  const job = JSON.parse(readFileSync(pending, "utf8"))
  if (job.day !== day || job.browser !== browser || job.newRankLimit !== newRankLimit) return undefined
  if (!/^[a-f0-9]{24}$/.test(job.id) || dirname(resolve(job.run)) !== resolve(logs)) {
    throw new Error("Invalid daily publication checkpoint")
  }
  if (!Object.values(publicationFiles(job.run)).every(existsSync)) {
    throw new Error("Daily publication checkpoint is missing its files")
  }
  return job
}

function prepare(previous) {
  const bookArgs = [join(here, "workbooks.py"), run, "--previous-best", previous.best, "--previous-new", previous.new, "--images", join(config.directory, "images"), "--day", day, "--category-top3", "--new-category-limit", String(newRankLimit)]
  const baseline = JSON.parse(execute(config.python, [...bookArgs, "--prepare"], true, 180_000))
  const entry = join(run, "entry.mjs")
  writeFileSync(entry, `globalThis.amazonRankingJob = ${JSON.stringify({ ...baseline, directory: run, trial, newRankLimit, detailBudgetMs: config.detailBudgetMs })
  }\nawait import(${JSON.stringify(pathToFileURL(join(here, "collect.mjs")).href)})\n`)
  if (config.chrome) {
    execute(process.execPath, [join(here, "chrome-collect.mjs"), config.chrome, entry], false, 100 * 60_000)
  } else {
    execute(config.ego, ["nodejs", "-e", `await import('${pathToFileURL(entry).href}')`], false, 100 * 60_000)
  }
  const quality = JSON.parse(readFileSync(join(run, "success.json"), "utf8"))
  report(JSON.stringify(quality))
  execute(config.python, bookArgs, false, 20 * 60_000)
  if (localOnly) return
  const { best, releases, sql } = publicationFiles(run)
  const output = JSON.parse(execute(config.python, [join(here, "snapshot.py"), "--best", best, "--new", releases, "--day", day, "--category-top3", "--new-category-limit", String(newRankLimit), "--issues", String(quality.noRankNodes), "--output", sql], true, 180_000))
  report(JSON.stringify(output))
  return { day, browser, run, id: output.id, newRankLimit }
}

try {
  if (config.pruneSameDayAfterArchive === true && config.driveArchive !== true) {
    throw new Error("D1 same-day retention requires Google Drive archiving")
  }
  const previous = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : config.seed
  if (localOnly) {
    prepare(previous)
    report("Excel files generated locally")
    console.log(run)
  } else {
    if (!trial && previous.published === day && previous.newRankLimit === newRankLimit && (!config.chrome || previous.browser === "chrome") && (!config.driveArchive || previous.driveArchive === true)) {
      report("Today's rankings were already published")
    } else {
      const publication = pendingForToday() ?? prepare(previous)
      if (publication.run !== run) report(`Resuming publication from ${publication.run}`)
      if (!trial) saveAtomic(pending, publication)
      const { best, releases, sql } = publicationFiles(publication.run)
      const databaseArgs = ["d1", "execute", "NEWSNOW_DB", "--remote", "--file", sql, "--yes"]
      if (trial) databaseArgs.push("--env", "preview")
      execute(process.execPath, [wrangler, ...databaseArgs], false, 6 * 60_000)
      if (!trial) {
        saveAtomic(state, { best, new: releases, published: day, browser, newRankLimit, snapshot: publication.id, driveArchive: config.driveArchive === true })
        rmSync(pending, { force: true })
      }
      rmSync(sql)
      report(`Published ${publication.id} (${trial ? "preview" : "production"})`)
    }
    if (!trial) {
      if (config.driveArchive === true) {
        const driveEnv = config.driveProxy ? { ...env, HTTPS_PROXY: config.driveProxy } : env
        execute(process.execPath, ["--use-env-proxy", join(here, "drive-sync.mjs"), config.directory, state, run], false, 15 * 60_000, driveEnv)
        if (config.pruneSameDayAfterArchive === true) {
          const publication = JSON.parse(readFileSync(state, "utf8"))
          if (publication.published !== day) throw new Error("D1 retention may only operate on today's publication")
          const receipts = JSON.parse(readFileSync(join(run, "drive-receipts.json"), "utf8"))
          prunePublishedDay({
            publication,
            archive: receipts.find(receipt => receipt.day === day),
            run,
            invoke: (...args) => execute(process.execPath, [wrangler, ...args], true, 90_000),
            report,
          })
        }
      }
      checkStorage()
    }
  }
} catch (error) {
  report(error.stack ?? String(error))
  console.error(`Amazon daily update failed. Log: ${join(run, "run.log")}`)
  process.exitCode = 1
} finally {
  closeSync(log)
  rmSync(lock)
}
