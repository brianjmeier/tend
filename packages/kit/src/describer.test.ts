import { describe, expect, test } from "bun:test"

import { KIT_DESCRIBER } from "./describer"

describe("KIT_DESCRIBER.prepareNote and tendiesIn", () => {
  test("namespaces multi-statement composed notes and extracts TendyNode IDs", () => {
    const prepared = KIT_DESCRIBER.prepareNote(
      "syncPlan",
      "syncPlan__",
      "Sync plan",
      [
        'root = Split("wide-left", [arch, code])',
        'arch = Diagram("Pipeline", "flow", [TendyNode("t-alder", "Working"), Node("r", "RPC", [], "", "same"), Edge("t-alder", "r", "sends", "solid", "", "same")])',
        'code = Code("Flush", "pseudocode", ["send(batch)"], [])',
      ].join("\n"),
    )
    expect(prepared.kind).toBe("prepared")
    if (prepared.kind === "prepared") {
      expect(prepared.card).toBe('syncPlan = Card([Title("Sync plan"), syncPlan__root])')
      expect(prepared.helpers).toContain("syncPlan__root = Split")
      expect(prepared.helpers).toContain("[syncPlan__arch, syncPlan__code]")
      const full = ['root = Stack("stack", [syncPlan])', prepared.card, prepared.helpers].join("\n")
      expect(KIT_DESCRIBER.tendiesIn(full)).toEqual(["t-alder"])
    }
  })

  test("refuses ASCII box-art diagrams inside Markdown notes and directs the agent to Diagram", () => {
    const box = KIT_DESCRIBER.prepareNote("plan", "plan__", "Flow", 'Markdown("```\\n┌──────┐   ┌──────┐\\n│ Auth │──▶│ Sync │\\n└──────┘   └──────┘\\n```")')
    expect(box.kind).toBe("refused")
    if (box.kind === "refused") expect(box.reasons.join("\n")).toContain("Diagram(...)")

    const arrows = KIT_DESCRIBER.prepareNote("plan", "plan__", "Flow", 'Markdown("Watcher --> Queue\\nQueue --> Receiver")')
    expect(arrows.kind).toBe("refused")
    if (arrows.kind === "refused") expect(arrows.reasons.join("\n")).toContain("Diagram(...)")
  })

  test("refuses non-note chrome parts inside a note", () => {
    const chrome = KIT_DESCRIBER.prepareNote("plan", "plan__", "Chrome", 'Head([Strips()])')
    expect(chrome.kind).toBe("refused")
    if (chrome.kind === "refused") expect(chrome.reasons.join("\n")).toContain("is not a note part")
  })
})
