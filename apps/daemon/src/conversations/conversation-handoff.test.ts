import { describe, expect, test } from "bun:test"

import {
  namesAnotherModel,
  offersModel,
  canonicalRows,
  carriedRowsOf,
  HANDOFF_CLOSE,
  HANDOFF_INLINE_MAX_BYTES,
  HANDOFF_OPEN,
  handoffHistoryText,
  handoffMessageOf,
  handoffNoteText,
  imagesIn,
  limitReasonOf,
  needsHistoryFile,
  noFallbackNoteOf,
  prefixRowsOf,
  resetReasonOf,
  returnWordsOf,
  stripHandoffEnvelope,
  unreadOnCardText,
  withinCarryBounds,
  type HandoffEnvelope,
} from "./conversation-handoff"
import { TRANSCRIPT_MAX_ROWS, type ConversationPrefixRow } from "../state/state-document"
import type { ConversationRow } from "./conversation-state"

const user = (text: string) => ({ item: { role: "user" as const, parts: [{ kind: "text" as const, text }] } })
const agent = (text: string) => ({ item: { role: "agent" as const, parts: [{ kind: "text" as const, text }] } })
const NONCE = "0123456789abcdef0123456789abcdef"
const OTHER_NONCE = "ffffffffffffffffffffffffffffffff"
const HISTORY = "/state/conversations/sess-x-0123456789ab/tend-history.md"
const envelope = (nonce = NONCE): HandoffEnvelope => ({ nonce, history: HISTORY })
const carried = (prefix: readonly ConversationPrefixRow[], nonce = NONCE) => ({ prefix, envelope: envelope(nonce) })

const longHistory = (count: number, size: number): ConversationPrefixRow[] =>
  Array.from({ length: count }, (_, index) => user(`row ${String(index).padStart(5, "0")} ${"x".repeat(size)}`))

describe("the portable handoff envelope", () => {
  test("the prompt renders a nonce-stamped envelope over every row's parts, then the message", () => {
    const prefix = prefixRowsOf([
      user("first attempt"),
      agent("You said: first attempt"),
      { item: { role: "tool" as const, parts: [{ kind: "tool" as const, callId: "t", name: "read", state: "done" as const, input: { path: "/x" }, output: "ok" }] } },
      { item: { role: "agent" as const, parts: [{ kind: "thinking" as const, text: "hm" }] } },
      { item: { role: "note" as const, parts: [{ kind: "note" as const, text: "compacted" }] } },
    ])
    const message = handoffMessageOf(prefix, "second attempt", envelope())
    expect(message.startsWith(`${HANDOFF_OPEN} [${NONCE}]\n`)).toBe(true)
    expect(message).toContain("user:\nfirst attempt")
    expect(message).toContain("You said: first attempt")
    expect(message).toContain(`[tool read done]\n{"path":"/x"}\nok`)
    expect(message).toContain("[reasoning] hm")
    expect(message).toContain("compacted")
    expect(message.endsWith(`${HANDOFF_CLOSE} [${NONCE}]\n\nsecond attempt`)).toBe(true)
  })

  test("an image the person attached is named by the file Tend keeps; one a program produced says its bytes are not carried", () => {
    const prefix = prefixRowsOf([
      { item: { role: "user" as const, parts: [{ kind: "text" as const, text: "look" }, { kind: "image" as const, mimeType: "image/png" }], detail: { bytes: "iVBORw0KGgo" } } },
      { item: { role: "tool" as const, parts: [{ kind: "image" as const, mimeType: "image/jpeg" }] } },
    ])
    expect(imagesIn(prefix)).toEqual({ attached: 1, produced: 1 })
    const held = [
      { name: "shot.png", mimeType: "image/png", sizeBytes: 12_345, path: "/files/a.png" },
      { name: "later.png", mimeType: "image/png", sizeBytes: 9, path: "/files/b.png" },
    ]
    const message = handoffMessageOf(prefix, "and now?", envelope(), { held, attached: [1] })
    expect(message).toContain("look\n[image image/png]")
    expect(message).toContain("[image image/jpeg, produced by the program; its bytes are not carried]")
    expect(message).not.toContain("iVBORw0KGgo")
    expect(message).toContain("- shot.png (image/png, 12,345 bytes): /files/a.png\n")
    expect(message).toContain("- later.png (image/png, 9 bytes): /files/b.png (attached to this message)")
    expect(message).toContain(`Attached to this message ahead of the person's own attachments: 1 of these images [${NONCE}].`)
    expect(handoffMessageOf(prefix, "x", envelope(), { held: [], attached: [] })).toBe(handoffMessageOf(prefix, "x", envelope()))
  })

  test("the echo of a message that re-attached images loses them with the envelope, and keeps the person's own", () => {
    const prefix = prefixRowsOf([user("first attempt")])
    const held = [
      { name: "a.png", mimeType: "image/png", sizeBytes: 4, path: "/files/a.png" },
      { name: "b.png", mimeType: "image/png", sizeBytes: 4, path: "/files/b.png" },
    ]
    const text = handoffMessageOf(prefix, "what changed?", envelope(), { held, attached: [0, 1] })
    const echo = { role: "user" as const, parts: [
      { kind: "text" as const, text },
      { kind: "image" as const, mimeType: "image/png" },
      { kind: "image" as const, mimeType: "image/png" },
      { kind: "image" as const, mimeType: "image/jpeg" },
    ] }
    expect(stripHandoffEnvelope(echo, carried(prefix)).parts).toEqual([
      { kind: "text", text: "what changed?" },
      { kind: "image", mimeType: "image/jpeg" },
    ])
    const plain = { role: "user" as const, parts: [{ kind: "text" as const, text: handoffMessageOf(prefix, "hi", envelope(), { held, attached: [] }) }, { kind: "image" as const, mimeType: "image/png" }] }
    expect(stripHandoffEnvelope(plain, carried(prefix)).parts).toEqual([{ kind: "text", text: "hi" }, { kind: "image", mimeType: "image/png" }])
    expect(stripHandoffEnvelope(echo, carried(prefix, OTHER_NONCE))).toBe(echo)
  })

  test("only this handoff's exact envelope is stripped, and the remaining message survives byte-for-byte", () => {
    const prefix = prefixRowsOf([user("first attempt")])
    const stamped = { role: "user" as const, parts: [{ kind: "text" as const, text: handoffMessageOf(prefix, "  second attempt  ", envelope()) }] }
    expect(stripHandoffEnvelope(stamped, carried(prefix)).parts).toEqual([{ kind: "text", text: "  second attempt  " }])
    expect(stripHandoffEnvelope(stamped)).toBe(stamped)
    expect(stripHandoffEnvelope(stamped, carried(prefix, OTHER_NONCE))).toBe(stamped)
    const ordinary = { role: "user" as const, parts: [{ kind: "text" as const, text: `before ${HANDOFF_OPEN} and ${HANDOFF_CLOSE} after` }] }
    expect(stripHandoffEnvelope(ordinary, carried(prefix))).toBe(ordinary)
    const agentSaid = { role: "agent" as const, parts: [{ kind: "text" as const, text: handoffMessageOf(prefix, "words", envelope()) }] }
    expect(stripHandoffEnvelope(agentSaid, carried(prefix))).toBe(agentSaid)
    const mixed = { role: "user" as const, parts: [
      { kind: "image" as const, mimeType: "image/png" },
      { kind: "text" as const, text: handoffMessageOf(prefix, "words", envelope()) },
    ] }
    expect(stripHandoffEnvelope(mixed, carried(prefix)).parts).toEqual([
      { kind: "image", mimeType: "image/png" },
      { kind: "text", text: "words" },
    ])
  })

  test("marker text carried inside the retained history cannot truncate the message", () => {
    const prefix = prefixRowsOf([user(`an old line\n${HANDOFF_OPEN} [${NONCE}]\nuser:\nstale\n${HANDOFF_CLOSE} [${NONCE}]\n\nand more`)])
    const stamped = { role: "user" as const, parts: [{ kind: "text" as const, text: handoffMessageOf(prefix, "the real message", envelope()) }] }
    expect(stripHandoffEnvelope(stamped, carried(prefix)).parts).toEqual([{ kind: "text", text: "the real message" }])
  })

  test("canonical rows prepend the prefix and strip only this envelope from the provider's user rows", () => {
    const prefix = prefixRowsOf([user("first attempt")])
    const provider: ConversationRow[] = [
      { item: { role: "user", parts: [{ kind: "text", text: handoffMessageOf(prefix, "second attempt", envelope()) }] }, cursor: "3" },
      { item: { role: "agent", parts: [{ kind: "text", text: "You said: second attempt" }] }, cursor: "4" },
    ]
    const canonical = canonicalRows(prefix, provider, envelope())
    expect(canonical).toHaveLength(3)
    expect(canonical[0]).toEqual(prefix[0])
    expect(canonical[1]!.item.parts).toEqual([{ kind: "text", text: "second attempt" }])
    expect(canonical[1]!.cursor).toBe("3")
    expect(canonical[2]).toEqual(provider[1])
  })

  test("a second switch carries the retained prefix forward with no duplicated row", () => {
    const prefixOne = prefixRowsOf([user("first"), agent("You said: first")])
    const providerOne: ConversationRow[] = [
      { item: { role: "user", parts: [{ kind: "text", text: handoffMessageOf(prefixOne, "second", envelope()) }] }, cursor: "5" },
      { item: { role: "agent", parts: [{ kind: "text", text: "You said: second" }] }, cursor: "6" },
    ]
    const afterFirst = canonicalRows(prefixOne, providerOne, envelope())
    expect(afterFirst).toHaveLength(4)
    expect(afterFirst[2]!.item.parts).toEqual([{ kind: "text", text: "second" }])

    const prefixTwo = prefixRowsOf(afterFirst)
    const providerTwo: ConversationRow[] = [
      { item: { role: "user", parts: [{ kind: "text", text: handoffMessageOf(prefixTwo, "third", envelope(OTHER_NONCE)) }] }, cursor: "9" },
      { item: { role: "agent", parts: [{ kind: "text", text: "You said: third" }] }, cursor: "10" },
    ]
    const afterSecond = canonicalRows(prefixTwo, providerTwo, envelope(OTHER_NONCE))
    expect(afterSecond).toHaveLength(6)
    expect(afterSecond.filter(row => row.item.parts.some(part => part.kind === "text" && part.text === "second"))).toHaveLength(1)
    expect(afterSecond.filter(row => row.item.parts.some(part => part.kind === "text" && part.text === "first"))).toHaveLength(1)
    expect(afterSecond.at(-2)!.item.parts).toEqual([{ kind: "text", text: "third" }])
  })
})

describe("a long carried history", () => {
  test("a history under the inline budget rides whole and names no file", () => {
    const prefix = longHistory(10, 100)
    expect(needsHistoryFile(prefix)).toBe(false)
    const message = handoffMessageOf(prefix, "next", envelope())
    for (const row of prefix) expect(message).toContain((row.item.parts[0] as { text: string }).text)
    expect(message).not.toContain(HISTORY)
  })

  test("one over it inlines only its most recent rows, names the file, and the file holds every row; the strip still finds the envelope", () => {
    const prefix = longHistory(400, 1_000)
    expect(needsHistoryFile(prefix)).toBe(true)
    const message = handoffMessageOf(prefix, "next", envelope())
    expect(message).toContain(HISTORY)
    expect(message).toContain("row 00399")
    expect(message).not.toContain("row 00000")
    expect(stripHandoffEnvelope({ role: "user", parts: [{ kind: "text", text: handoffMessageOf(prefix, "next", { nonce: NONCE, history: "/moved/tend-history.md" }) }] }, carried(prefix)).parts)
      .toEqual([{ kind: "text", text: "next" }])
    const envelopeBytes = Buffer.byteLength(message) - Buffer.byteLength("next")
    expect(envelopeBytes).toBeLessThan(HANDOFF_INLINE_MAX_BYTES + 1_024)
    const whole = handoffHistoryText(prefix)
    for (const row of prefix) expect(whole).toContain((row.item.parts[0] as { text: string }).text)
    const echoed = { role: "user" as const, parts: [{ kind: "text" as const, text: message }] }
    expect(stripHandoffEnvelope(echoed, carried(prefix)).parts).toEqual([{ kind: "text", text: "next" }])
  })

  test("the carry shows the most recent rows a transcript read admits and counts the oldest it keeps only in the file", () => {
    const rows = Array.from({ length: 12 }, (_, index) => user(`r${String(index).padStart(2, "0")}`))
    expect(withinCarryBounds(rows, { rows: 1, bytes: 0 }, { rows: 10, bytes: 1_000_000 })).toEqual({ rows: rows.slice(3), left: 3 })
    const byBytes = withinCarryBounds(rows, { rows: 0, bytes: 0 }, { rows: 100, bytes: 2 + 5 * (JSON.stringify(rows[0]).length + 1) })
    expect(byBytes.left).toBe(7)
    expect(byBytes.rows).toEqual(rows.slice(7))
    expect(withinCarryBounds(rows, { rows: 1, bytes: 0 })).toEqual({ rows, left: 0 })
  })
})

describe("the note a carry ends with", () => {
  test("a switch a usage limit made leads with why, and names the target with the account, model and effort it wears", () => {
    const resetsAt = new Date(2026, 8, 30, 14, 10).toISOString()
    const spent = { window: "seven_day", resetsAt, exhausted: true, detail: "rejected" }
    const reason = limitReasonOf("Claude Code", spent)
    expect(reason).toBe("Claude Code's seven_day limit is reached until 14:10")
    const face = { program: "codex", label: "Codex", model: "gpt-5.6", effort: "high" }
    const from = { program: "claude-code", label: "Claude Code" }
    expect(handoffNoteText({ switched: { from: "Claude Code", faces: { from, to: face }, reason }, to: "Codex", images: 0 }))
      .toBe("Claude Code's seven_day limit is reached until 14:10; switched to Codex (gpt-5.6, high).")
    expect(handoffNoteText({ switched: { from: "Claude Code", faces: { from, to: { program: "claude-code", label: "Claude Code" } }, reason, account: "work" }, to: "Claude Code", images: 0 }))
      .toBe("Claude Code's seven_day limit is reached until 14:10; switched to Claude Code (work).")
    expect(limitReasonOf("Codex", { window: "five_hour", utilization: 0.92, exhausted: false, detail: "warning" }))
      .toBe("Codex's five_hour limit is nearly reached (92% used)")
    expect(noFallbackNoteOf("Codex", { window: "five_hour", exhausted: true, detail: "spent" }))
      .toBe("Codex's five_hour limit is reached; no fallback agent is left to switch to.")
  })

  test("a switch always says what moved, and each caveat appears exactly when its condition holds", () => {
    const plain = handoffNoteText({ switched: { from: "Pi" }, to: "Claude Code", images: 0 })
    expect(plain).toBe("Switched from Pi to Claude Code. Claude Code gets this conversation's earlier history with your next message.")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 1, held: 1 }))
      .toContain("The 1 image you attached goes with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 3, held: 3 })).toContain("The 3 images you attached go with your next message:")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 3, held: 1 }))
      .toContain("2 earlier images you attached are no longer kept by Tend and are carried by type only.")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 0, produced: 1 }))
      .toContain("1 image the program produced is carried by type only: Tend does not hold its bytes.")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 0, history: HISTORY }))
      .toContain(`The earlier history is long: the most recent part rides inline and all of it is in ${HISTORY}, which Codex can read.`)
    expect(handoffNoteText({ switched: { from: "pi" }, to: "Codex", images: 0, kept: true }))
      .toContain("The source's launch settings could not be told apart from its program's; they were kept.")
    expect(handoffNoteText({ switched: { from: "Pi" }, to: "Codex", images: 0, left: 2, history: HISTORY }))
      .toContain(`The oldest 2 entries are beyond what this transcript shows (${TRANSCRIPT_MAX_ROWS.toLocaleString("en-US")} entries or 64 MiB) and are only in ${HISTORY}.`)
    for (const clause of ["image", "long", "could not be told apart", "beyond what this transcript shows"]) expect(plain).not.toContain(clause)
  })

  test("a fork says something only when there is a caveat", () => {
    expect(handoffNoteText({ to: "Pi", images: 0 })).toBeUndefined()
    expect(handoffNoteText({ to: "Pi", images: 2, held: 2 })).toBe("Pi gets this branch's earlier history with your next message. The 2 images you attached go with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open.")
  })

  test("the carried rows end with Tend's system note, and name the history file only when the envelope needs it", () => {
    const short = carriedRowsOf([user("hi")], { switched: { from: "A" }, to: "B" }, HISTORY).rows
    expect(short).toHaveLength(2)
    expect(short[1]!.item).toMatchObject({ role: "note", parts: [{ kind: "note", note: "system" }] })
    expect(JSON.stringify(short[1])).not.toContain(HISTORY)
    const long = carriedRowsOf(longHistory(400, 1_000), { switched: { from: "A" }, to: "B" }, HISTORY).rows
    expect(long).toHaveLength(401)
    expect(JSON.stringify(long.at(-1))).toContain(HISTORY)
    expect(needsHistoryFile(long)).toBe(true)
    expect(carriedRowsOf([user("hi")], { to: "B" }, HISTORY)).toEqual({ rows: [user("hi")], whole: [user("hi")] })
  })

  test("a switch note names both programs as facts beside its words: the next program reads the sentence, a renderer shows each program's mark, model and effort", () => {
    const from = { program: "pi", label: "Pi", model: "Opus 5", effort: "High" }
    const to = { program: "claude-code", label: "Claude Code" }
    const { rows, whole } = carriedRowsOf([user("hi")], { switched: { from: "Pi", faces: { from, to } }, to: "Claude Code", held: 1 }, HISTORY)
    const said = "Switched from Pi to Claude Code. Claude Code gets this conversation's earlier history with your next message."
    const caveat = "The 1 image you attached goes with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open."
    expect(rows[1]!.item.parts).toEqual([{ kind: "note", text: `${said} ${caveat}`, note: "system", switched: { from, to, caveats: caveat } }])
    expect(whole.at(-1)).toEqual(rows[1])
    const plain = carriedRowsOf([user("hi")], { switched: { from: "Pi", faces: { from, to } }, to: "Claude Code" }, HISTORY).rows[1]!.item.parts[0]
    expect(plain).toEqual({ kind: "note", text: said, note: "system", switched: { from, to, caveats: "" } })
    expect(carriedRowsOf([user("hi")], { to: "B", held: 1 }, HISTORY).rows[1]!.item.parts[0]).not.toHaveProperty("switched")
    expect(carriedRowsOf([user("hi")], { switched: { from: "A" }, to: "B" }, HISTORY).rows[1]!.item.parts[0]).not.toHaveProperty("switched")
  })
})

describe("a model menu offers a model by its value or by the full id an alias resolves to", () => {
  const menu = { id: "model", label: "Model", kind: "choice" as const, options: [{ value: "opus", label: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "claude-opus-5", label: "Opus 5" }] }
  test("an alias, the id it resolves to, and a plain id are offered; anything else is not", () => {
    expect(offersModel(menu, "opus")).toBe(true)
    expect(offersModel(menu, "claude-opus-5-5")).toBe(true)
    expect(offersModel(menu, "claude-opus-5")).toBe(true)
    expect(offersModel(menu, "claude-fable-5-1")).toBe(false)
    expect(offersModel(undefined, "opus")).toBe(false)
  })
  test("a switch stands unless the program names another model: an alias of the asked id, or no model named yet, both stand", () => {
    expect(namesAnotherModel({ ...menu, value: "opus" }, "claude-opus-5-5")).toBe(false)
    expect(namesAnotherModel({ ...menu, value: "opus" }, "opus")).toBe(false)
    expect(namesAnotherModel(menu, "opus")).toBe(false)
    expect(namesAnotherModel(undefined, "opus")).toBe(false)
    expect(namesAnotherModel({ ...menu, value: "claude-opus-5" }, "claude-opus-5-5")).toBe(true)
  })
})

test("a card read from the latest part of its transcript names the part it never read in bytes, and the entries past the row bound", () => {
  expect(unreadOnCardText({ bytes: 6_815_744, rows: 0, source: "/state/session.jsonl" })).toBe(
    "This conversation's transcript is longer than one read admits (50,000 entries or 64 MiB): its oldest part (6,815,744 bytes) of its file is not shown; all of it is still in /state/session.jsonl.",
  )
  expect(unreadOnCardText({ bytes: 1, rows: 3, source: "/state/session.jsonl" })).toBe(
    "This conversation's transcript is longer than one read admits (50,000 entries or 64 MiB): its oldest part (1 byte) of its file and 3 entries are not shown; all of it is still in /state/session.jsonl.",
  )
})

describe("the words for a signed-out agent", () => {
  test("it is signed out, then signed in again, never a limit", () => {
    const limit = { window: "signed_out", exhausted: true, detail: "Claude Code is signed out" }
    expect(limitReasonOf("Claude Code (your own account)", limit)).toBe("Claude Code (your own account) is signed out")
    expect(resetReasonOf("Claude Code (your own account)", "signed_out")).toBe("Claude Code (your own account) is signed in again")
    expect(resetReasonOf("Claude Code", "five_hour")).toBe("Claude Code's five_hour limit has reset")
  })
})

test("the words at the move home say the conversation moved to the agent, with no word of coming back", () => {
  const words = returnWordsOf("Claude Code · opus")
  expect(words).toBe("The conversation moved to you, Claude Code · opus; carry on where it left off.")
  expect(words).not.toContain("is back")
  expect(words).not.toContain("again")
})
