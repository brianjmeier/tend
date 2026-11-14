import { describe, expect, test } from "bun:test"

import { decodeView, subjectOfGarden } from "./view"
import type { Json } from "./decode"
import { GardenId, SessionId } from "./ids"

describe("the catalogue a Tendy draws into a region", () => {
  test("A drawn face names only its session, so it always shows the agent's live state; a face drawn with its own state, role slot or callsign is the \"can't show this\" box", () => {
    expect(decodeView({ kind: "face", session: "s-quiet-heron" })).toEqual({ kind: "face", session: "s-quiet-heron" as SessionId })
    const drawnWithMore: Json[] = [
      { kind: "face", session: "s-quiet-heron", state: { kind: "idle" } },
      { kind: "face", session: "s-quiet-heron", slot: 3 },
      { kind: "face", session: "s-quiet-heron", callsign: "quiet-heron" },
    ]
    drawnWithMore.forEach((entry) => expect(decodeView(entry)).toEqual({ kind: "unknown", value: entry }))
  })

  test("A prose entry carries markdown, never HTML; a prose drawn with its own html is the \"can't show this\" box", () => {
    expect(decodeView({ kind: "prose", markdown: "**2** of 6" })).toEqual({ kind: "prose", markdown: "**2** of 6" })
    const html = { kind: "prose", html: "<b>2</b> of 6" }
    expect(decodeView(html)).toEqual({ kind: "unknown", value: html })
    const both = { kind: "prose", markdown: "2", html: "<b>2</b>" }
    expect(decodeView(both)).toEqual({ kind: "unknown", value: both })
  })

  test("an entry this build does not know, or cannot read, decodes as unknown carrying what came, and an unknown entry sent on decodes as itself", () => {
    const entries: Json[] = [{ kind: "sparkline", points: [1, 2] }, { kind: "heading", text: "x" }, { items: [] }, "prose", null, 7]
    entries.forEach((entry) => {
      const decoded = decodeView(entry)
      expect(decoded).toEqual({ kind: "unknown", value: entry })
      expect(decodeView(JSON.parse(JSON.stringify(decoded)))).toEqual(decoded)
    })
  })

  test("a chip whose state is in the serde spelling is the \"can't show this\" box", () => {
    const old = { kind: "chip", state: { state: "idle" } }
    expect(decodeView(old)).toEqual({ kind: "unknown", value: old })
  })

  test("one bad draw inside a stack leaves the rest of the stack showing", () => {
    expect(decodeView({ kind: "stack", items: [{ kind: "prose", markdown: "ok" }, { kind: "face" }] })).toEqual({
      kind: "stack",
      items: [{ kind: "prose", markdown: "ok" }, { kind: "unknown", value: { kind: "face" } }],
    })
  })

  test("a garden opens as Home, a session's own garden as that agent, any other by its id", () => {
    expect(subjectOfGarden(GardenId.spelled("home"))).toEqual({ kind: "home" })
    expect(subjectOfGarden(GardenId.spelled("s-quiet-heron"))).toEqual({ kind: "agent", session: "s-quiet-heron" as SessionId })
    expect(subjectOfGarden(GardenId.spelled("payments"))).toEqual({ kind: "garden", garden: "payments" as GardenId })
  })
})
