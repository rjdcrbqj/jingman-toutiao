import { spawnSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = fileURLToPath(new URL(".", import.meta.url))
const root = resolve(here, "../..")
const [configPath, flag] = process.argv.slice(2)
const config = JSON.parse(readFileSync(configPath, "utf8"))
const timezone = "Asia/Shanghai"
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date())
const trial = flag === "--preview"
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
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js")
const env = { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONPATH: config.pythonLibraries }
const options = { cwd: root, env, windowsHide: true, stdio: ["ignore", log, log] }
function report(value) {
  writeFileSync(log, `${new Date().toISOString()} ${value}\n`)
}
function execute(program, args, capture = false, timeout = 0) {
  const result = spawnSync(program, args, capture ? { ...options, timeout, encoding: "utf8", stdio: ["ignore", "pipe", log] } : { ...options, timeout })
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
    const marker = join(config.directory, "storage-warning-acknowledged")
    report(`Database storage: ${bytes} / ${limits.limitBytes} bytes`)
    if (bytes * 100 < limits.limitBytes * limits.warningPercent) {
      rmSync(marker, { force: true })
      return
    }
    if (existsSync(marker)) return

    const message = `京漫头条榜单存储已达 ${limits.warningPercent}%。当前已用 ${Math.round(bytes / 1_000_000)} / ${limits.limitBytes / 1_000_000} MB，请安排扩容或迁移历史榜单。`
    const popup = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$popup = New-Object -ComObject WScript.Shell; if ($popup.Popup($env:JINGMAN_STORAGE_NOTICE, 45, \"京漫头条 · 榜单存储\", 48) -ne 1) { exit 1 }"], { ...options, env: { ...env, JINGMAN_STORAGE_NOTICE: message }, timeout: 55_000 })
    report(`Storage threshold reached: ${bytes} bytes. Notification acknowledged: ${popup.status === 0}`)
    if (popup.status === 0) writeFileSync(marker, new Date().toISOString())
  } catch (error) {
    report(`Storage check failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

try {
  const previous = existsSync(state) ? JSON.parse(readFileSync(state, "utf8")) : config.seed
  if (!trial && previous.published === day) {
    report("Today's rankings were already published")
  } else {
    const bookArgs = [join(here, "workbooks.py"), run, "--previous-best", previous.best, "--previous-new", previous.new, "--images", join(config.directory, "images"), "--day", day, "--category-top3"]
    const baseline = JSON.parse(execute(config.python, [...bookArgs, "--prepare"], true, 180_000))
    const entry = join(run, "entry.mjs")
    writeFileSync(entry, `globalThis.amazonRankingJob = ${JSON.stringify({ ...baseline, directory: run, trial })
    }\nawait import(${JSON.stringify(pathToFileURL(join(here, "collect.mjs")).href)})\n`)
    execute(config.ego, ["nodejs", "-e", `await import('${pathToFileURL(entry).href}')`], false, 100 * 60_000)
    const quality = JSON.parse(readFileSync(join(run, "success.json"), "utf8"))
    report(JSON.stringify(quality))
    execute(config.python, bookArgs, false, 10 * 60_000)
    const best = join(run, `Amazon美国站家居三级类目畅销榜_${day}.xlsx`)
    const releases = join(run, `Amazon美国站家居三级类目新品榜_${day}.xlsx`)
    const sql = join(run, "snapshot.sql")
    const output = JSON.parse(execute(config.python, [join(here, "snapshot.py"), "--best", best, "--new", releases, "--day", day, "--category-top3", "--issues", String(quality.noRankNodes), "--output", sql], true, 180_000))
    report(JSON.stringify(output))
    const databaseArgs = ["d1", "execute", "NEWSNOW_DB", "--remote", "--file", sql, "--yes"]
    if (trial) databaseArgs.push("--env", "preview")
    execute(process.execPath, [wrangler, ...databaseArgs], false, 6 * 60_000)
    if (!trial) {
      const next = `${state}.tmp`
      writeFileSync(next, JSON.stringify({ best, new: releases, published: day }))
      renameSync(next, state)
    }
    rmSync(sql)
    report(`Published ${output.id} (${trial ? "preview" : "production"})`)
  }
  if (!trial) checkStorage()
} catch (error) {
  report(error.stack ?? String(error))
  console.error(`Amazon daily update failed. Log: ${join(run, "run.log")}`)
  process.exitCode = 1
} finally {
  closeSync(log)
  rmSync(lock)
}
