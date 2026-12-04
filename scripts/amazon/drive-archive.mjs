import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, isAbsolute, join } from "node:path"

const validDay = /^\d{4}-\d{2}-\d{2}$/

export function queueArchive(directory, books) {
  if (!validDay.test(books.published)) throw new Error("Invalid Drive archive date")
  const files = [books.best, books.new]
  if (files.some(file => typeof file !== "string" || !isAbsolute(file) || !/\.xlsx$/i.test(file))
    || basename(files[0]) === basename(files[1])) {
    throw new Error("Expected two distinct Excel archive paths")
  }
  const queue = join(directory, "drive-pending")
  mkdirSync(queue, { recursive: true })
  const entry = join(queue, `${books.published}.json`)
  writeFileSync(`${entry}.tmp`, JSON.stringify(files))
  renameSync(`${entry}.tmp`, entry)
}

export async function uploadPendingArchives(directory, openArchive, report) {
  const queue = join(directory, "drive-pending")
  if (!existsSync(queue)) return []
  const entries = readdirSync(queue).filter(name => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort()
  if (!entries.length) return []
  const archive = await openArchive()
  const receipts = []
  const failures = []
  for (const name of entries) {
    const day = basename(name, ".json")
    const entry = join(queue, name)
    try {
      const files = JSON.parse(readFileSync(entry, "utf8"))
      const uploads = []
      for (const file of files) {
        uploads.push(await archive.put(day, basename(file), readFileSync(file)))
      }
      receipts.push({ day, root: archive.root, files: uploads })
      rmSync(entry)
      report(`Both Excel files uploaded to Google Drive for ${day}; checksums verified`)
    } catch (error) {
      failures.push(day)
      report(`Google Drive upload for ${day} pending: ${error.message}`)
    }
  }
  if (failures.length) throw new Error(`Google Drive archives pending for ${failures.join(", ")}`)
  return receipts
}
