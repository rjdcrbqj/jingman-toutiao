import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
// eslint-disable-next-line test/no-import-node-test
import { test } from "node:test"
import { queueArchive, uploadPendingArchives } from "./drive-archive.mjs"

test("keeps failed uploads pending and preserves both workbook names and bytes on retry", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "jingman-drive-queue-"))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const day = "2026-11-20"
  const best = join(directory, "Amazon三级类目畅销榜_2026-11-20.xlsx")
  const releases = join(directory, "Amazon三级类目新品榜_2026-11-20.xlsx")
  writeFileSync(best, "best workbook")
  writeFileSync(releases, "new workbook")
  queueArchive(directory, { published: day, best, new: releases })
  const pending = join(directory, "drive-pending", `${day}.json`)
  const uploaded = []
  let failed = false
  const open = async () => ({
    root: "root-folder",
    async put(date, name, content) {
      assert.equal(date, day)
      uploaded.push([name, content.toString()])
      if (name.includes("新品") && !failed) {
        failed = true
        throw new Error("simulated interruption")
      }
      return { name, size: content.length, folder: "date-folder" }
    },
  })
  const report = () => {}
  await assert.rejects(uploadPendingArchives(directory, open, report), /pending/)
  assert.ok(existsSync(pending))
  const [result] = await uploadPendingArchives(directory, open, report)
  assert.equal(result.files.length, 2)
  assert.equal(existsSync(pending), false)
  assert.deepEqual(uploaded.map(([, text]) => text), ["best workbook", "new workbook", "best workbook", "new workbook"])
  assert.ok(uploaded[0][0].includes("三级类目畅销榜"))
  assert.ok(uploaded[1][0].includes("三级类目新品榜"))
})
