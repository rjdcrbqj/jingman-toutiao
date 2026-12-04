import { createHash } from "node:crypto"
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"

const database = "NEWSNOW_DB"
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const snapshotPattern = /^[a-f0-9]{24}$/
const bookmarkPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{8}){2}-[a-f0-9]{32}$/

export function prunePublishedDay({ publication, archive, run, invoke, report }) {
  const { published: day, snapshot, best, new: releases } = publication
  if (!datePattern.test(day) || !snapshotPattern.test(snapshot)) {
    throw new Error("D1 retention requires a verified publication date and snapshot ID")
  }

  if (archive?.day !== day || archive.files?.length !== 2
    || !archive.files[0]?.folder || archive.files[0].folder !== archive.files[1]?.folder
    || archive.files[0].id === archive.files[1].id || basename(best) === basename(releases)) {
    throw new Error("D1 retention requires both verified Google Drive files in the date folder")
  }
  for (const path of [best, releases]) {
    const record = archive.files.find(item => item.name === basename(path))
    const bytes = readFileSync(path)
    if (!record?.id || record.size !== bytes.length || record.md5 !== createHash("md5").update(bytes).digest("hex")) {
      throw new Error("Google Drive receipt differs from the published Excel files")
    }
  }

  const versions = () => {
    const sql = `SELECT id FROM amazon_rankings_snapshots WHERE day = '${day}' ORDER BY collected DESC, id DESC;`
    const [answer] = JSON.parse(invoke("d1", "execute", database, "--remote", "--command", sql, "--json"))
    if (answer?.success !== true || !Array.isArray(answer.results)
      || answer.results.some(row => !snapshotPattern.test(row.id))) {
      throw new Error("Unable to identify the production D1 snapshots for this date")
    }
    return answer.results.map(row => row.id)
  }

  const [latest, ...removed] = versions()
  if (latest !== snapshot) throw new Error("The archived publication is no longer the latest D1 snapshot")
  if (!removed.length) {
    report(`D1 retention for ${day}: already has one verified snapshot`)
    return 0
  }

  const { bookmark } = JSON.parse(invoke("d1", "time-travel", "info", database, "--json"))
  if (!bookmarkPattern.test(bookmark)) throw new Error("D1 Time Travel did not return a valid recovery point")
  const file = join(run, "d1-retention-bookmark.json")
  writeFileSync(`${file}.tmp`, JSON.stringify({ database, day, snapshot, removed, bookmark, createdAt: new Date().toISOString() }))
  renameSync(`${file}.tmp`, file)
  report(`D1 recovery point saved before retention for ${day}: ${file}`)

  const ids = removed.map(id => `'${id}'`).join(", ")
  const sql = `DELETE FROM amazon_rankings_snapshots
WHERE day = '${day}' AND id IN (${ids})
  AND '${snapshot}' = (
    SELECT id FROM amazon_rankings_snapshots WHERE day = '${day}' ORDER BY collected DESC, id DESC LIMIT 1
  );`
  const [answer] = JSON.parse(invoke("d1", "execute", database, "--remote", "--command", sql, "--json"))
  if (answer?.success !== true) throw new Error("D1 retention request failed")
  const after = versions()
  if (after.length !== 1 || after[0] !== snapshot) throw new Error("D1 latest snapshot changed during retention")
  report(`D1 retention for ${day}: kept ${snapshot}, removed ${removed.length} older snapshot(s)`)
  return removed.length
}
