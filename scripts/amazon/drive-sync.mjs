import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"
import { queueArchive, uploadPendingArchives } from "./drive-archive.mjs"
import { openDriveArchive } from "./google-drive.mjs"

const [directory, state, run] = process.argv.slice(2)
try {
  const publication = JSON.parse(readFileSync(state, "utf8"))
  queueArchive(directory, publication)
  const receipts = await uploadPendingArchives(directory, () => openDriveArchive(directory), console.log)
  if (receipts.length) writeFileSync(join(run, "drive-receipts.json"), JSON.stringify(receipts))
} catch (error) {
  console.error(`Google Drive archive pending: ${error.message}`)
  process.exitCode = 1
}
