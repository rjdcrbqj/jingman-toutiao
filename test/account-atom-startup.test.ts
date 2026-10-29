import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { createStore } from "jotai"
import type { WritableAtom } from "jotai"
import { createUnimport } from "unimport"
import { describe, expect, it, vi } from "vitest"
import type { PrimitiveMetadata } from "../shared/types"
import { projectDir } from "../shared/dir"
import { readGuestPreferences } from "../shared/account-client-state"

describe("account atom startup", () => {
  it("imports display state without reading guest storage before the provider starts", async () => {
    const reads: string[] = []
    vi.stubGlobal("localStorage", { getItem: (key: string) => {
      reads.push(key)
      return null
    } })
    vi.resetModules()
    try {
      // A variable dynamic import keeps this app module out of the composite node
      // project's source list while Vitest still executes its real module body.
      const modulePath = "../src/atoms/primitiveMetadataAtom"
      const { primitiveMetadataAtom } = await import(modulePath) as { primitiveMetadataAtom: WritableAtom<PrimitiveMetadata, [PrimitiveMetadata], void> }
      const store = createStore()
      expect(reads).toEqual([])
      expect(store.get(primitiveMetadataAtom).data.focus).toEqual([])
      const initial = store.get(primitiveMetadataAtom)
      store.set(primitiveMetadataAtom, { ...initial, action: "sync", data: { ...initial.data, focus: ["nowcoder"] } })
      expect(store.get(primitiveMetadataAtom).data.focus).toEqual(["nowcoder"])
      expect(reads).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("does not auto-inject an app atom dependency into the shared account lifecycle", async () => {
    const atomsDirectory = join(projectDir, "src/atoms")
    const accountFile = join(projectDir, "shared/account-client-state.ts")
    // Exercise the actual configured export scanner/injector, not a text assertion.
    const importer = createUnimport({ dirs: [atomsDirectory] })
    await importer.init()
    const result = await importer.injectImports(await readFile(accountFile, "utf8"), accountFile)
    expect(result.imports.filter(entry => entry.from.replaceAll("\\", "/").includes("/src/atoms/"))).toEqual([])
  })

  it("still reads legacy guest focus and theme when the account owner requests migration", () => {
    const values = new Map([["metadata", JSON.stringify({ data: { focus: ["freebuf"] } })], ["color-scheme", JSON.stringify("light")]])
    expect(readGuestPreferences({ getItem: key => values.get(key) ?? null, setItem: () => {}, removeItem: () => {} })).toEqual({ focus: ["freebuf"], theme: "light", column: "hottest" })
  })
})
