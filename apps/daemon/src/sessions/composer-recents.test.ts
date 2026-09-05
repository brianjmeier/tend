import { describe, expect, test } from "bun:test"

import { noteRecentModel, sameComposer } from "./composer-recents"
import { COMPOSER_RECENTS_MAX, emptyStateDocument, projectSnapshot } from "../state/state-document"

const model = (modelId: string) => ({ provider: "litellm", modelId })

describe("the composer's recents (ledger 59)", () => {
  test("a chosen model leads the list, once; the list is capped and rides the snapshot", () => {
    let document = emptyStateDocument()
    for (const id of ["a", "b", "c", "d", "e", "f", "b"]) {
      document = noteRecentModel(document, model(id)) ?? document
    }
    expect(document.composer?.recents.map((entry) => entry.modelId)).toEqual(["b", "f", "e", "d", "c"])
    expect(document.composer?.recents.length).toBe(COMPOSER_RECENTS_MAX)
    expect(projectSnapshot(document).composer).toEqual(document.composer)
  })

  test("noting the model already at the head changes nothing", () => {
    const document = noteRecentModel(emptyStateDocument(), model("a"))!
    expect(noteRecentModel(document, model("a"))).toBeUndefined()
    expect(sameComposer(document.composer, { recents: [model("a")] })).toBe(true)
    expect(sameComposer(document.composer, { recents: [model("b")] })).toBe(false)
    expect(sameComposer(undefined, undefined)).toBe(true)
  })
})
