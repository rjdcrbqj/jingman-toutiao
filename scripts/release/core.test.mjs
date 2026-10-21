import assert from "node:assert/strict"
// This tool deliberately uses Node's runner so release checks need no browser/test transforms.
// eslint-disable-next-line test/no-import-node-test
import { test as it } from "node:test"
import { isManagedProduction, releasePipeline, rollbackTarget, safeTrackedPaths } from "./core.mjs"

function fixture(fail = "") {
  const calls = []
  let current = { id: "old", sha: "before" }
  const a = {
    current: async () => ({ ...current }),
    check: async () => step("check"),
    build: async () => step("build"),
    backup: async () => step("backup"),
    preview: async () => {
      step("preview")
      return { id: "preview", url: "https://preview.test" }
    },
    smoke: async d => step(d.id === "preview" ? "preview-smoke" : "production-smoke"),
    database: async () => step("database"),
    publish: async () => {
      current = { id: "new", sha: "candidate" }
      step("publish")
      return current
    },
    rollback: async (id) => {
      step("rollback")
      assert.equal(id, "old")
      current = { id: "old", sha: "before" }
    },
    record: async (d) => {
      calls.push("record")
      return d
    },
  }
  function step(name) {
    calls.push(name)
    if (name === fail) throw new Error(name)
  }
  return { a, calls, get current() {
    return current
  } }
}
it("preview backs up first and never mutates production/database", async () => {
  const f = fixture()
  const r = await releasePipeline(f.a, { mode: "preview", sha: "candidate" })
  assert.equal(r.status, "preview-passed")
  assert.deepEqual(f.calls, ["check", "build", "backup", "preview", "preview-smoke", "record"])
})
for (const fail of ["check", "build", "backup", "preview", "preview-smoke", "database"]) {
  it(`${fail} failure never publishes`, async () => {
    const f = fixture(fail)
    await assert.rejects(releasePipeline(f.a, { mode: "publish", sha: "candidate" }))
    assert.ok(!f.calls.includes("publish"))
    assert.equal(f.current.id, "old")
  })
}
it("publishes tested artifact only after database backup", async () => {
  const f = fixture()
  const r = await releasePipeline(f.a, { mode: "publish", sha: "candidate" })
  assert.equal(r.status, "published")
  assert.deepEqual(f.calls, ["check", "build", "backup", "preview", "preview-smoke", "database", "publish", "production-smoke", "record"])
})
for (const fail of ["publish", "production-smoke"]) {
  it(`${fail} error after switching restores prior deployment`, async () => {
    const f = fixture(fail)
    await assert.rejects(releasePipeline(f.a, { mode: "publish", sha: "candidate" }))
    assert.equal(f.current.id, "old")
    assert.ok(f.calls.includes("rollback"))
  })
}
it("concurrent production changes stop promotion", async () => {
  const f = fixture()
  let reads = 0
  f.a.current = async () => ({ id: ++reads === 1 ? "old" : "other", sha: "other" })
  await assert.rejects(releasePipeline(f.a, { mode: "publish", sha: "candidate" }), /正式站/)
  assert.ok(!f.calls.includes("publish"))
})
it("never rolls back another operator's deployment", async () => {
  const f = fixture("production-smoke")
  f.a.current = async () => f.calls.includes("publish") ? { id: "other", sha: "someone" } : { id: "old", sha: "before" }
  await assert.rejects(releasePipeline(f.a, { mode: "publish", sha: "candidate" }))
  assert.ok(!f.calls.includes("rollback"))
})
it("rollback rejects preview, failed, current or foreign deployment", () => {
  const d = { id: "old", environment: "production", project_name: "site", latest_stage: { status: "success" } }
  assert.equal(rollbackTarget(d, "new", "site").id, "old")
  for (const patch of [{ environment: "preview" }, { id: "new" }, { project_name: "foreign" }, { latest_stage: { status: "failure" } }])
    assert.throws(() => rollbackTarget({ ...d, ...patch }, "new", "site"))
})
it("tracked private files block backup, harmless examples allowed", () => {
  assert.doesNotThrow(() => safeTrackedPaths(["src/app.ts", "account-env.example", "migrations/0001_accounts.sql"]))
  for (const file of [".env", ".env.local", "wrangler.toml", ".dev.vars", "secrets/key.pem", ".superpowers/test.md", "backups/users.sql"])
    assert.throws(() => safeTrackedPaths([file]), file)
})
it("rollback failure is explicitly reported and recorded", async () => {
  const f = fixture("production-smoke")
  f.a.rollback = async () => {
    throw new Error("offline")
  }
  await assert.rejects(releasePipeline(f.a, { mode: "publish", sha: "candidate" }), /恢复失败/)
  assert.ok(f.calls.includes("record"))
})

it("rollback menu only includes archived baseline or successful tool releases", () => {
  const d = { id: "new", environment: "production", latest_stage: { status: "success" }, deployment_trigger: { metadata: { commit_hash: "1234567890", commit_message: "Jingman release 12345678" } } }
  assert.equal(isManagedProduction(d, "baseline"), true)
  assert.equal(isManagedProduction({ ...d, id: "baseline", deployment_trigger: undefined }, "baseline"), true)
  assert.equal(isManagedProduction({ ...d, deployment_trigger: undefined }, "baseline"), false)
  assert.equal(isManagedProduction({ ...d, environment: "preview" }, "baseline"), false)
  assert.equal(isManagedProduction({ ...d, latest_stage: { status: "failure" } }, "baseline"), false)
})

it("production receipt keeps the database recovery point", async () => {
  const f = fixture()
  f.a.database = async () => ({ kind: "time-travel", bookmark: "restore-point" })
  const result = await releasePipeline(f.a, { mode: "publish", sha: "candidate" })
  assert.equal(result.database.bookmark, "restore-point")
})
