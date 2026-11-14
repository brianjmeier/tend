import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { GardenId, ModelId, SessionId, SettingId, SkillName, gardenOfSession, idKind, passes, sessionOfGarden } from "./ids"

describe("an id", () => {
  test("passes one grammar: 1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit", () => {
    expect(SessionId.parse("s-quiet-heron")).toEqual({ kind: "id", id: "s-quiet-heron" as SessionId })
    expect(["", "-lead", ".hidden", "has space", "a/b", "x".repeat(129)].map((text) => SessionId.parse(text).kind)).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ])
    expect(SessionId.parse("x".repeat(128)).kind).toBe("id")
  })

  test("a refusal names the kind of id, the text and the grammar", () => {
    expect(SessionId.parse("a b")).toEqual({
      kind: "refused",
      refusal: { kind: "SessionId", text: "a b", grammar: "1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit" },
    })
    expect(decodeWith(SessionId, "a b")).toEqual({ kind: "refused", why: 'value: not a SessionId: "a b" (1 to 128 letters, digits, \'.\', \'_\', \':\' or \'-\', starting with a letter or digit)' })
    expect(decodeWith(SessionId, 7).kind).toBe("refused")
  })

  test("a model joins ids by a slash, as a program names it", () => {
    expect(ModelId.parse("anthropic/claude-sonnet").kind).toBe("id")
    expect(["anthropic/", "/claude", "a//b"].map((text) => ModelId.parse(text).kind)).toEqual(["refused", "refused", "refused"])
    expect(SessionId.parse("anthropic/claude-sonnet").kind).toBe("refused")
  })

  test("a skill's name is one lowercase path segment", () => {
    expect(SkillName.parse("review-pr").kind).toBe("id")
    expect(["Review", "a:b", "..", "a/b"].map((text) => SkillName.parse(text).kind)).toEqual(["refused", "refused", "refused", "refused"])
  })

  test("a setting holds room for a fence before the longest role id", () => {
    expect(SettingId.parse(`fence.${"r".repeat(128)}`).kind).toBe("id")
    expect(SettingId.parse(`fence.${"r".repeat(129)}`).kind).toBe("refused")
  })

  test("an id spelled in the source that breaks the grammar throws where it is spelled", () => {
    expect(GardenId.spelled("home")).toBe("home" as GardenId)
    expect(() => GardenId.spelled("no home")).toThrow("not a GardenId")
  })

  test("another module's id kind shares the grammar", () => {
    const ToolId = idKind<string & { readonly tool: true }>("ToolId", "the id grammar", passes)
    expect(ToolId.parse("pr").kind).toBe("id")
    expect(ToolId.parse("p r")).toEqual({ kind: "refused", refusal: { kind: "ToolId", text: "p r", grammar: "the id grammar" } })
  })

  test("a session's own garden is named by the session's id, and a garden made from a name has no session", () => {
    const session = SessionId.spelled("s-quiet-heron")
    expect(sessionOfGarden(gardenOfSession(session))).toBe(session)
    expect(sessionOfGarden(GardenId.spelled("payments"))).toBeNull()
  })
})
