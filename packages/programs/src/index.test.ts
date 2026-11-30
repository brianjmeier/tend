import { attachedFileLine, withAttachmentManifest } from "./attachments"
import { describe, expect, test } from "bun:test"

import { ModelId, ProgramName } from "../../protocol/src/index"
import {
  CredentialName,
  FILES_GIVE,
  NONE,
  gated,
  providerReason,
  readOwnCall,
  renderGuidance,
  sameRoute,
  saysSignedOut,
  sharedTakes,
  tendGuidance,
  type CallTable,
  type Who,
  type Route,
} from "./index"

const route = (credential: Route["credential"]): Route => ({
  program: ProgramName.spelled("fake"),
  credential,
  model: ModelId.spelled("provider-a:large"),
  effort: null,
})

describe("capabilities", () => {
  test("a program is gated by a blocking hook or by its own asks, and by nothing else", () => {
    expect(gated(NONE)).toBe(false)
    expect(gated({ ...NONE, blockingHook: true })).toBe(true)
    expect(gated({ ...NONE, ownApprovalAsks: true })).toBe(true)
    expect(gated({ ...NONE, steer: true, queue: true, followUp: true, fork: true, toolsListChanged: true })).toBe(false)
  })
})

const FERN: Who = { name: "Fern", role: "builder", stands: { kind: "in", parent: "Moss" }, tools: ["files.give"], skills: [] }

describe("Tend's guidance", () => {
  test("it renders every item and then where the program's own setup puts Tend's tools", () => {
    const rendered = renderGuidance(tendGuidance(FERN), "PLACE")
    for (const item of tendGuidance(FERN).items) expect(rendered).toContain(item)
    expect(rendered).toContain("Tend's tools are at PLACE.")
  })

  test("its first words name the Tendy, the role it wears and the garden it stands in, and point at garden.about", () => {
    expect(tendGuidance(FERN).items[0]).toBe(
      "You are Fern, a Tendy: one of the agents a person directs in Tend. You wear the role builder. You stand in Moss's garden. The person follows your work on Tend's boards, not in this chat: keep your replies here short. `garden.about` explains Tend's words and says where you stand.",
    )
  })

  test("Home's Tendy is told it heads Home, the garden every other grows in", () => {
    expect(tendGuidance({ name: "Tendy", role: "gardener", stands: { kind: "home" }, tools: ["files.give"], skills: [] }).items[0]).toContain("You wear the role gardener. You head Home, the garden every other garden grows in.")
  })

  test("it names no tool that Tend does not have", () => {
    const rendered = renderGuidance(tendGuidance(FERN), "PLACE")
    for (const missing of ["code.save", "code.run"]) expect(rendered).not.toContain(missing)
  })

  test("files.give names its trigger", () => {
    expect(tendGuidance(FERN).items).toContain(FILES_GIVE)
    expect(FILES_GIVE).toContain("Whenever you would point the person at a path on your machine")
    expect(FILES_GIVE).toContain("`files.give`")
  })

  test("files.give is told only to a role that holds it", () => {
    expect(tendGuidance({ ...FERN, role: "reader", tools: [] }).items).not.toContain(FILES_GIVE)
  })

  test("a role that holds tendy.standing and tendy.leaveResult is told, after keeping its replies short, to set its standing whenever it changes, the end included, and to leave its result, never only in this chat", () => {
    expect(tendGuidance({ ...FERN, tools: ["tendy.standing", "tendy.leaveResult"] }).items[0]).toContain(
      "keep your replies here short. Set `tendy.standing` whenever where you stand changes, the end included: it is what the boards show of you. When you finish or cannot go on, leave your result with `tendy.leaveResult`, never only in this chat. `garden.about` explains",
    )
  })

  test("a role that holds tendy.standing alone is told of its standing and not of a result", () => {
    const first = tendGuidance({ name: "Tendy", role: "gardener", stands: { kind: "home" }, tools: ["files.give", "tendy.standing"], skills: [] }).items[0]!
    expect([first.includes("Set `tendy.standing` whenever where you stand changes, the end included: it is what the boards show of you."), first.includes("as you start each step"), first.includes("`tendy.leaveResult`")]).toEqual([true, false, false])
  })

  test("after the role it wears, a Tendy reads each of its role's skills by name and description, one to a line, before where it stands", () => {
    const skills = [
      { name: "gardening", description: "You head a garden: start a Tendy for each piece of work, do none of it yourself and relay nothing." },
      { name: "saving", description: "Call saving.where first." },
    ]
    expect(tendGuidance({ name: "Tendy", role: "gardener", stands: { kind: "home" }, tools: ["tendy.standing"], skills }).items[0]).toBe(
      [
        "You are Tendy, a Tendy: one of the agents a person directs in Tend. You wear the role gardener. Your role's skills, each to open before the act it names, by its name in your program's own list of skills:",
        "`gardening`: You head a garden: start a Tendy for each piece of work, do none of it yourself and relay nothing.",
        "`saving`: Call saving.where first.",
        "You head Home, the garden every other garden grows in. The person follows your work on Tend's boards, not in this chat: keep your replies here short. Set `tendy.standing` whenever where you stand changes, the end included: it is what the boards show of you. `garden.about` explains Tend's words and says where you stand.",
      ].join("\n"),
    )
  })

  test("a role with no skill reads no word of skills", () => {
    expect(tendGuidance(FERN).items.join("\n")).not.toContain("skill")
  })

  test("a role that holds neither is told of neither", () => {
    const first = tendGuidance({ ...FERN, role: "reader", tools: ["pr.unread", "pr.judge"] }).items[0]!
    expect([first.includes("`tendy.standing`"), first.includes("`tendy.leaveResult`")]).toEqual([false, false])
  })

  test("it names no tool or place of one program's setup", () => {
    const rendered = renderGuidance(tendGuidance(FERN), "PLACE").toLowerCase()
    for (const particular of ["codemode", "code-mode", "code mode", "mcp__", "tool_code"]) expect(rendered).not.toContain(particular)
  })
})

describe("routes", () => {
  test("a move that keeps the model on another credential is another route", () => {
    const work = route({ kind: "home", name: CredentialName.spelled("work") })
    const personal = route({ kind: "home", name: CredentialName.spelled("personal") })
    expect(sameRoute(work, route({ kind: "home", name: CredentialName.spelled("work") }))).toBe(true)
    expect(sameRoute(work, personal)).toBe(false)
    expect(sameRoute(work, route({ kind: "tag", name: CredentialName.spelled("work") }))).toBe(false)
    expect(sameRoute(route({ kind: "own" }), { ...route({ kind: "own" }), effort: null })).toBe(true)
  })
})

describe("a delivery's files", () => {
  test("the manifest names each file with its type, size and path after the words, under one header, and words alone stay as they are", () => {
    const file = { name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, path: "/claimed/notes.txt", base64: null }
    expect(withAttachmentManifest("look", [])).toBe("look")
    expect(withAttachmentManifest("look", [attachedFileLine(file)])).toBe('look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]')
    expect(withAttachmentManifest("", [attachedFileLine(file)])).toBe('[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]')
  })
})

describe("a program's own calls", () => {
  const TABLE: CallTable = [
    ["Bash", { kind: "shell", field: "command" }],
    ["Write", { kind: "call", call: "edit", field: "file_path", absent: null }],
    ["Grep", { kind: "call", call: "read", field: "path", absent: "." }],
  ]

  test("a call reads by its tool, and one naming its subject unreadably is unread", () => {
    expect(readOwnCall(TABLE, "Bash", { command: "ls" })).toEqual({ kind: "command", line: "ls" })
    expect(readOwnCall(TABLE, "Write", { file_path: "/w/a" })).toEqual({ kind: "tool", call: "edit", subject: "/w/a" })
    expect(readOwnCall(TABLE, "Grep", { pattern: "x" })).toEqual({ kind: "tool", call: "read", subject: "." })
    expect(readOwnCall(TABLE, "Write", { file_path: 3 })).toEqual({ kind: "tool", call: "edit", subject: null })
    expect(readOwnCall(TABLE, "Write", { content: "hi" })).toEqual({ kind: "tool", call: "edit", subject: null })
    expect(readOwnCall(TABLE, "Grep", { path: ["."] })).toEqual({ kind: "tool", call: "read", subject: null })
    expect(readOwnCall(TABLE, "Bash", { cmd: "ls" })).toEqual({ kind: "tool", call: "other", subject: null })
    expect(readOwnCall(TABLE, "mcp__slack__send", {})).toEqual({ kind: "tool", call: "mcp", subject: "mcp__slack__send {}" })
    expect(readOwnCall(TABLE, "Task", {})).toEqual({ kind: "tool", call: "other", subject: "Task {}" })
  })
})

describe("what a provider said", () => {
  test("a refusal keeps the provider's first clause", () => {
    expect(providerReason("You have hit your weekly limit. It resets Monday.")).toBe("You have hit your weekly limit")
    expect(providerReason("  Five-hour limit reached · resets 3pm")).toBe("Five-hour limit reached")
    expect(providerReason("Usage limit reached; try later")).toBe("Usage limit reached")
  })

  test("text that does not open with words says nothing", () => {
    expect(providerReason("429 Too Many Requests")).toBeNull()
    expect(providerReason("")).toBeNull()
  })

  test("a long clause is cut at a word and marked", () => {
    const long = `Limit ${"word ".repeat(60)}`.trim()
    const kept = providerReason(long)
    expect(kept?.endsWith("…")).toBe(true)
    expect([...(kept ?? "")].length).toBeLessThanOrEqual(121)
    expect(kept?.slice(0, -1).endsWith(" ")).toBe(false)
  })
})

describe("account homes", () => {
  test("a home shares every entry but the named ones, or only the named ones, a trailing star naming every entry it begins", () => {
    expect(sharedTakes({ kind: "all-except", names: [".credentials.json", "statsig*"] }, "settings.json")).toBe(true)
    expect(sharedTakes({ kind: "all-except", names: [".credentials.json", "statsig*"] }, "statsig.cache")).toBe(false)
    expect(sharedTakes({ kind: "only", names: ["sessions"] }, "sessions")).toBe(true)
    expect(sharedTakes({ kind: "only", names: ["sessions"] }, "auth.json")).toBe(false)
  })

  test("a status reads as signed out whatever its spacing", () => {
    const signIn = { login: ["login"], device: false, status: ["status"], signedOut: "Not logged in" }
    expect(saysSignedOut(signIn, "Status:\n  Not   logged\nin\n")).toBe(true)
    expect(saysSignedOut(signIn, "Logged in as someone")).toBe(false)
  })
})
