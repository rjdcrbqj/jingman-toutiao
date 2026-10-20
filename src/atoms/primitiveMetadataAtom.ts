import type { FixedColumnID, PrimitiveMetadata, SourceID } from "@shared/types"
import { fixedColumnIds, metadata } from "@shared/metadata"
import { sources } from "@shared/sources"
import { typeSafeObjectEntries, typeSafeObjectFromEntries } from "@shared/type.util"
import { atom } from "jotai"
import type { Update } from "./types"

const initialMetadata = typeSafeObjectFromEntries(typeSafeObjectEntries(metadata)
  .filter(([id]) => fixedColumnIds.includes(id as FixedColumnID))
  .map(([id, val]) => [id, val.sources] as [FixedColumnID, SourceID[]]))
export function preprocessMetadata(target: PrimitiveMetadata): PrimitiveMetadata {
  return {
    data: {
      ...initialMetadata,
      focus: [...new Set(target.data.focus.filter(id => sources[id]).map(id => sources[id].redirect ?? id))],
    },
    action: target.action,
    updatedTime: target.updatedTime,
  }
}

// Display state only. The account lifecycle decides whether an explicit edit belongs
// to guest storage or to the current cloud account; cloud values never reach storage.
// Provider owns guest reads; useSync hydrates this empty display after startup.
const baseAtom = atom<PrimitiveMetadata>({ updatedTime: 0, data: { ...initialMetadata, focus: [] }, action: "init" })
const primitiveMetadataAtom = atom(get => get(baseAtom), (get, set, update: Update<PrimitiveMetadata>) => {
  const next = typeof update === "function" ? update(get(baseAtom)) : update
  set(baseAtom, preprocessMetadata(next))
})

// Export separately so the auto-import scanner does not register writer parameters.
export { primitiveMetadataAtom }
