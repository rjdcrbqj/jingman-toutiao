import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
// eslint-disable-next-line test/no-import-node-test
import { test } from "node:test"
import { prunePublishedDay } from "./retention.mjs"

const day = "2026-11-20"
const keep = "b".repeat(24)
const old = "a".repeat(24)
const historical = "c".repeat(24)
const olderHistory = "d".repeat(24)
const bookmark = "0000016c-00000000-00005129-fe451062e01a44b52501a84bedb705ee"

function fixture(context) {
  const run = mkdtempSync(join(tmpdir(), "jingman-retention-"))
  const db = new DatabaseSync(":memory:")
  context.after(() => {
    db.close()
    rmSync(run, { recursive: true, force: true })
  })
  db.exec("PRAGMA foreign_keys = ON")
  db.exec(readFileSync(new URL("../../migrations/0005_amazon_rankings.sql", import.meta.url), "utf8"))
  const snapshots = db.prepare("INSERT INTO amazon_rankings_snapshots VALUES (?, ?, ?, 3, 3, 0, 'best.xlsx', 'new.xlsx')")
  for (const [id, date, time] of [[keep, day, "2026-11-20T02:00:00Z"], [old, day, "2026-11-20T01:00:00Z"], [historical, "2026-11-19", "2026-11-19T03:00:00Z"], [olderHistory, "2026-11-19", "2026-11-19T02:00:00Z"]]) {
    snapshots.run(id, date, time)
    db.prepare("INSERT INTO amazon_rankings_parts VALUES (?, 'best.xlsx', 0, X'0102')").run(id)
  }
  const best = join(run, "best.xlsx")
  const releases = join(run, "new.xlsx")
  const archive = {
    day,
    files: ["best.xlsx", "new.xlsx"].map((name, i) => {
      writeFileSync(join(run, name), name)
      return { name, id: String(i + 1), folder: "date-folder", size: name.length, md5: createHash("md5").update(name).digest("hex") }
    }),
  }
  const publication = { published: day, snapshot: keep, best, new: releases }
  const calls = []
  const invoke = (...args) => {
    if (args[1] === "time-travel") {
      calls.push("bookmark")
      return JSON.stringify({ bookmark })
    }
    const sql = args[args.indexOf("--command") + 1]
    if (sql.trimStart().startsWith("DELETE")) {
      calls.push("delete")
      const backup = JSON.parse(readFileSync(join(run, "d1-retention-bookmark.json"), "utf8"))
      assert.equal(backup.bookmark, bookmark)
      assert.deepEqual(backup.removed, [old])
      const result = db.prepare(sql).run()
      return JSON.stringify([{ success: true, results: [], meta: { changes: result.changes } }])
    }
    calls.push("select")
    const results = db.prepare(sql).all()
    return JSON.stringify([{ success: true, results, meta: {} }])
  }
  return { publication, archive, run, invoke, report: () => {}, db, calls }
}

test("saves a recovery point then deletes only older snapshots for the archived publication's date", (context) => {
  const f = fixture(context)
  assert.equal(prunePublishedDay(f), 1)
  assert.deepEqual(f.calls, ["select", "bookmark", "delete", "select"])
  const actual = f.db.prepare("SELECT id FROM amazon_rankings_snapshots ORDER BY id").all().map(row => row.id)
  assert.deepEqual(actual, [keep, historical, olderHistory])
  const parts = f.db.prepare("SELECT snapshot FROM amazon_rankings_parts ORDER BY snapshot").all().map(row => row.snapshot)
  assert.deepEqual(parts, actual)
})

test("refuses a missing or mismatched Drive receipt before touching D1", (context) => {
  const f = fixture(context)
  f.archive.files[1].md5 = "0".repeat(32)
  assert.throws(() => prunePublishedDay(f), /Drive/)
  assert.deepEqual(f.calls, [])
  assert.ok(!existsSync(join(f.run, "d1-retention-bookmark.json")))
})

test("keeps every row if the official latest version differs from the archived publication", (context) => {
  const f = fixture(context)
  f.publication.snapshot = old
  assert.throws(() => prunePublishedDay(f), /latest/)
  assert.deepEqual(f.calls, ["select"])
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM amazon_rankings_snapshots").get().n, 4)
})

test("does not delete if another version appears after the recovery point", (context) => {
  const f = fixture(context)
  const original = f.invoke
  f.invoke = (...args) => {
    const result = original(...args)
    if (args[1] === "time-travel") {
      f.db.prepare("INSERT INTO amazon_rankings_snapshots VALUES (?, ?, ?, 3, 3, 0, 'best.xlsx', 'new.xlsx')")
        .run("e".repeat(24), day, "2026-11-20T03:00:00Z")
    }
    return result
  }
  assert.throws(() => prunePublishedDay(f), /latest|changed/)
  assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM amazon_rankings_snapshots").get().n, 5)
})
